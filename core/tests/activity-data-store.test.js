const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const store = require('../dist/config/activity-data-store');

function withOverrideDir(fn) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qq-farm-activity-data-'));
    const previous = process.env.FARM_ACTIVITY_DATA_DIR;
    process.env.FARM_ACTIVITY_DATA_DIR = dir;
    try {
        return fn(dir);
    } finally {
        if (previous === undefined) delete process.env.FARM_ACTIVITY_DATA_DIR;
        else process.env.FARM_ACTIVITY_DATA_DIR = previous;
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

function writeJson(file, data, mtimeSec) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
    if (mtimeSec) fs.utimesSync(file, mtimeSec, mtimeSec);
}

test('默认目录里登记了川蜀纪行的活动窗口', () => {
    const windows = store.getDirectoryWindows();
    const travel = windows.find(window => window.id === '2026122501');
    assert.ok(travel, '默认数据应包含川蜀纪行窗口');
    assert.equal(travel.name, '川蜀纪行');
    assert.deepEqual(travel.groupIds, ['2026122500', '2026122501']);
    assert.equal(travel.beginSec, 1796954400);
    assert.equal(travel.endSec, 1799510399);
});

test('运行时覆盖目录优先，文件改动后无需重启即可读到新数据', () => {
    withOverrideDir((dir) => {
        const file = path.join(dir, 'directory-windows.json');
        writeJson(file, [{ id: '9999001', groupIds: ['9999001'], name: '临时活动', beginSec: 100, endSec: 200 }], 1_700_000_000);
        const first = store.getDirectoryWindows();
        assert.equal(first.length, 1);
        assert.equal(first[0].name, '临时活动');
        const versionBefore = store.getActivityDataVersion('directory-windows');

        // 覆盖文件后把 mtime 推到未来，模拟一次真实编辑。
        writeJson(file, [{ id: '9999001', groupIds: ['9999001'], name: '临时活动二期', beginSec: 100, endSec: 300 }], 1_700_000_600);
        const second = store.getDirectoryWindows();
        assert.equal(second[0].name, '临时活动二期');
        assert.equal(second[0].endSec, 300);
        const versionAfter = store.getActivityDataVersion('directory-windows');
        assert.notEqual(versionAfter, versionBefore, 'mtime 变化后版本号必须递增');
        assert.equal(store.describeActivityData('directory-windows').file, file);
    });
});

test('reloadActivityData 清缓存并推进版本，数据仍可继续读取', () => {
    withOverrideDir((dir) => {
        const file = path.join(dir, 'travel-2026122501.json');
        const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/activity-data/travel-2026122501.json'), 'utf8'));
        catalog.cities = [{ city_id: 4010101, name: '成都改', card_list: [] }];
        writeJson(file, catalog, 1_700_000_000);
        const before = store.getActivityDataVersion('travel-2026122501');
        assert.equal(store.getActivityData('travel-2026122501').cities[0].name, '成都改');

        const result = store.reloadActivityData();
        assert.equal(result.cleared > 0, true);
        const after = store.getActivityDataVersion('travel-2026122501');
        assert.ok(after > before, 'reload 后版本号必须递增');
        assert.equal(store.getActivityData('travel-2026122501').cities[0].name, '成都改');
        assert.equal(store.describeActivityData('travel-2026122501').file, file);
    });
});

test('活动窗口按组 ID 命中，未知 ID 返回 null', () => {
    const travel = store.getActivityWindow(['2026122500']);
    assert.ok(travel);
    assert.equal(travel.id, '2026122501');
    assert.equal(store.getActivityWindow(['2026010100']), null);
    assert.equal(store.getActivityWindow([]), null);
});

test('活动目录注入读取运行时登记表：补缺口但不重复注入', () => {
    const { registerConfiguredDirectoryWindows } = require('../dist/services/activity-center');
    withOverrideDir((dir) => {
        writeJson(path.join(dir, 'directory-windows.json'), [
            { id: '9999001', groupIds: ['9999001', '9999002'], name: '临时活动', beginSec: 100, endSec: 200 },
        ], 1_700_000_000);
        const injected = registerConfiguredDirectoryWindows([]);
        assert.equal(injected.length, 1);
        assert.equal(injected[0].id, '9999001');
        assert.equal(injected[0].name, '临时活动');
        assert.equal(injected[0].beginTime, 100);
        assert.equal(injected[0].endTime, 200);

        const already = registerConfiguredDirectoryWindows([{ id: '9999002', name: '服务端下发' }]);
        assert.equal(already.length, 1, '服务端已下发同组 ID 时不得重复注入');
        assert.equal(already[0].name, '服务端下发');
    });
});

test('listActivityDataFiles 同时给出默认目录与覆盖目录', () => {
    withOverrideDir((dir) => {
        writeJson(path.join(dir, 'extra.json'), {}, 1_700_000_000);
        const files = store.listActivityDataFiles();
        assert.ok(files.source.includes('travel-2026122501.json'));
        assert.ok(files.source.includes('directory-windows.json'));
        assert.ok(files.override.includes('extra.json'));
        assert.ok(files.overrideDir.startsWith(dir));
    });
});
