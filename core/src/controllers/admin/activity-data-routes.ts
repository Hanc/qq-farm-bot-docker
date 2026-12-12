import type { Application } from 'express';
import type { AdminContext } from './context';

export {};

/**
 * 活动数据热更新（增量方案）：业务数据放在 `data/activity-data/*.json`，
 * 调一次 reload 即让运行中的账号用上新数据，不需要重建镜像或重启进程。
 */
const store = require('../../config/activity-data-store');
const { createAuthRequired } = require('./middleware');

export function mountActivityDataRoutes(app: Application, ctx: AdminContext): void {
    app.use('/api/activity-data', createAuthRequired(ctx));

    // 只读诊断：当前装载来源、默认/覆盖目录文件清单、已登记的目录窗口。
    app.get('/api/activity-data/info', (req: any, res: any) => {
        try {
            res.json({
                ok: true,
                data: {
                    files: store.listActivityDataFiles(),
                    windows: store.getDirectoryWindows(),
                },
            });
        } catch (error: any) {
            res.status(500).json({ ok: false, error: error?.message || String(error) });
        }
    });

    app.post('/api/activity-data/reload', async (req: any, res: any) => {
        try {
            // 主进程先清缓存；业务 worker 各有一份模块缓存，由 provider 逐个通知。
            const local = store.reloadActivityData();
            let workers: any[] = [];
            if (ctx.provider && typeof ctx.provider.reloadActivityData === 'function') {
                workers = await ctx.provider.reloadActivityData();
            }
            res.json({
                ok: true,
                data: {
                    ...local,
                    workers,
                    windows: store.getDirectoryWindows(),
                },
            });
        } catch (error: any) {
            res.status(500).json({ ok: false, error: error?.message || String(error) });
        }
    });
}
