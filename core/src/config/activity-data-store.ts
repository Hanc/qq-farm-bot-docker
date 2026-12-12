export {};

/**
 * 活动数据运行时装载器（增量方案）。
 *
 * 目的：新增/调整活动数据不必重新构建镜像。读取顺序：
 *   1. `$FARM_DATA_DIR/activity-data/<name>.json`（运行时覆盖，优先）
 *   2. `core/src/activity-data/<name>.json`（随镜像发布的默认值）
 *
 * 缓存按文件 mtime 失效：改文件后下一次读取自动生效；`reloadActivityData()`
 * 用于显式清理（管理端接口），版本号随之递增，消费方据此重建派生索引。
 */
const fs = require('node:fs');
const path = require('node:path');
const { getResourcePath, getDataDir } = require('../config/runtime-paths');

const SOURCE_DIR: string = getResourcePath('activity-data');
const REGISTRY_FILE = 'directory-windows';

interface CacheEntry {
    data: any;
    file: string;
    mtimeMs: number;
    version: number;
}

const cache = new Map<string, CacheEntry>();
let generation = 0;

function overrideDir(): string {
    return process.env.FARM_ACTIVITY_DATA_DIR
        ? path.resolve(process.env.FARM_ACTIVITY_DATA_DIR)
        : path.join(getDataDir(), 'activity-data');
}

function normalizeName(name: string): string {
    return name.endsWith('.json') ? name : `${name}.json`;
}

function resolveFile(name: string): string {
    const file = normalizeName(name);
    const override = path.join(overrideDir(), file);
    if (fs.existsSync(override)) return override;
    return path.join(SOURCE_DIR, file);
}

function mtimeOf(file: string): number {
    try {
        return fs.statSync(file).mtimeMs;
    } catch {
        return 0;
    }
}

function ensureEntry(name: string): CacheEntry {
    const file = resolveFile(name);
    const mtimeMs = mtimeOf(file);
    const cached = cache.get(name);
    if (cached && cached.file === file && cached.mtimeMs === mtimeMs) return cached;
    if (!mtimeMs) throw new Error(`活动数据不存在: ${name}（查找 ${file}）`);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    generation += 1;
    const entry: CacheEntry = { data, file, mtimeMs, version: generation };
    cache.set(name, entry);
    return entry;
}

/** 读取活动数据；文件变化（mtime）时自动重载。 */
export function getActivityData(name: string): any {
    return ensureEntry(name).data;
}

/** 数据版本号：每次文件变化或显式 reload 都会递增，用于重建派生索引。 */
export function getActivityDataVersion(name: string): number {
    return ensureEntry(name).version;
}

/** 当前装载来源，供管理端诊断。 */
export function describeActivityData(name: string): { name: string, file: string, version: number } {
    const entry = ensureEntry(name);
    return { name, file: entry.file, version: entry.version };
}

export interface DirectoryWindowConfig {
    id: string;
    groupIds: string[];
    name: string;
    beginSec: number;
    endSec: number;
}

function normalizeWindow(raw: any): DirectoryWindowConfig | null {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || '').trim();
    const name = String(raw.name || '').trim();
    const beginSec = Number(raw.beginSec);
    const endSec = Number(raw.endSec);
    if (!id || !name) return null;
    if (!Number.isFinite(beginSec) || !Number.isFinite(endSec) || endSec <= beginSec) return null;
    const groupIds = Array.isArray(raw.groupIds)
        ? raw.groupIds.map((value: unknown) => String(value).trim()).filter(Boolean)
        : [];
    if (!groupIds.includes(id)) groupIds.push(id);
    return { id, groupIds, name, beginSec, endSec };
}

/** 活动目录里需要本地兜底展示的窗口（`activity-data/directory-windows.json`）。 */
export function getDirectoryWindows(): DirectoryWindowConfig[] {
    let raw: any;
    try {
        raw = getActivityData(REGISTRY_FILE);
    } catch {
        return [];
    }
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeWindow).filter(Boolean) as DirectoryWindowConfig[];
}

/** 按活动 ID（含组 ID）查窗口，找不到返回 null。 */
export function getActivityWindow(activityIds: readonly unknown[]): DirectoryWindowConfig | null {
    const wanted = new Set(activityIds.map(value => String(value || '').trim()).filter(Boolean));
    if (wanted.size === 0) return null;
    for (const window of getDirectoryWindows()) {
        if (window.groupIds.some(id => wanted.has(id))) return window;
    }
    return null;
}

/** 显式重载：清缓存并把版本号推进一格，消费方下一次调用会重建派生数据。 */
export function reloadActivityData(): { version: number, cleared: number } {
    const cleared = cache.size;
    cache.clear();
    generation += 1;
    return { version: generation, cleared };
}

/** 诊断用：列出默认目录与运行时覆盖目录里的 json 文件。 */
export function listActivityDataFiles(): { sourceDir: string, overrideDir: string, source: string[], override: string[] } {
    const list = (dir: string) => {
        try {
            return fs.readdirSync(dir).filter(name => name.endsWith('.json')).sort();
        } catch {
            return [];
        }
    };
    return { sourceDir: SOURCE_DIR, overrideDir: overrideDir(), source: list(SOURCE_DIR), override: list(overrideDir()) };
}

module.exports = {
    getActivityData,
    getActivityDataVersion,
    describeActivityData,
    getDirectoryWindows,
    getActivityWindow,
    reloadActivityData,
    listActivityDataFiles,
    SOURCE_DIR,
    REGISTRY_FILE,
};
