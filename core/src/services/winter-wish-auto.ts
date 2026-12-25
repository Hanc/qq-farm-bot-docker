export {};

// 雪乡围炉安全全自动任务：
// - 自动领取有福同享福气值档位奖励（share_reward milestones）与每日福利（若服务端开放）
// - 仅使用背包里免费的祈愿券自动祈愿（单抽 10 张、十抽 100 张，每轮最多 3 批防突发流量）
// - 绝不自动花钻石买券，也不自动花星尘兑换装扮（保留星尘给用户自选）
const WINTER_WISH_CHECK_INTERVAL_MS = 10 * 60 * 1000;
const WINTER_WISH_INITIAL_DELAY_MS = 25_000;
const WINTER_WISH_CHECK_PHASE_MS = 23 * 60 * 1000;
const WINTER_WISH_TASK_SPACER_MS = 1200;
const WINTER_WISH_SHARE_ACTIVITY_ID = '2026122204';
const TICKET_COST_PER_WISH = 10;
const MAX_DRAW_BATCHES_PER_TICK = 3;

function createWinterWishAutomation(deps: {
    getActivity: () => Promise<any>;
    drawWish: (count: number) => Promise<any>;
    operateShare: (activityId: string, action: string, input?: any) => Promise<any>;
    getServerTimeSec: () => number;
    log: (module: string, message: string, meta?: any) => void;
    sleep?: (ms: number) => Promise<void>;
}) {
    const {
        getActivity,
        drawWish,
        operateShare,
        getServerTimeSec,
        log,
    } = deps;
    const sleep = deps.sleep || ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
    const oncePerDayLog = new Map<string, string>();

    function todayKey(): string {
        return new Date((getServerTimeSec() + 8 * 3600) * 1000).toISOString().slice(0, 10);
    }

    function logOnce(key: string, message: string, meta: any = {}): void {
        const mark = `${todayKey()}:${key}`;
        if (oncePerDayLog.get(key) === mark) return;
        oncePerDayLog.set(key, mark);
        log('活动', message, { module: 'activity', event: '雪乡围炉自动', ...meta });
    }

    function formatRewards(result: any): string {
        const rewards = Array.isArray(result?.rewards) ? result.rewards : [];
        if (!rewards.length) return '';
        const text = rewards.slice(0, 6).map((item: any) => `${item?.name || item?.item_id || ''}×${item?.count || 0}`).join('、');
        return `，获得 ${text}${rewards.length > 6 ? ' 等' : ''}`;
    }

    async function runWinterWishAutomation(enabled: boolean): Promise<void> {
        if (!enabled) return;

        let activity: any = null;
        try {
            activity = await getActivity();
        } catch (e: any) {
            logOnce('load_error', `雪乡围炉自动检查跳过: ${e?.message || e}`, { result: 'error', action: 'load' });
            return;
        }
        if (!activity || !activity.active) {
            logOnce('inactive', '雪乡围炉活动未开放或已结束，本轮跳过', { result: 'skip', action: 'window' });
            return;
        }

        // 1. 有福同享：领取福气值档位奖励
        if (activity.share?.canClaimMilestones === true) {
            try {
                const res = await operateShare(WINTER_WISH_SHARE_ACTIVITY_ID, 'milestones');
                log('活动', `雪乡围炉自动领取福气值档位奖励${formatRewards(res)}`, {
                    module: 'activity', event: '雪乡围炉自动', result: 'success', action: 'milestones',
                });
            } catch (e: any) {
                logOnce('milestones_error', `雪乡围炉自动领取福气值档位奖励失败: ${e?.message || e}`, { result: 'error', action: 'milestones' });
            }
            await sleep(WINTER_WISH_TASK_SPACER_MS);
        }

        // 2. 有福同享：若服务端开放每日福利则自动领取
        if (Number(activity.share?.dailyReward) > 0 && !activity.share?.dailyRewardClaimed) {
            try {
                const res = await operateShare(WINTER_WISH_SHARE_ACTIVITY_ID, 'daily');
                log('活动', `雪乡围炉自动领取有福同享每日福利${formatRewards(res)}`, {
                    module: 'activity', event: '雪乡围炉自动', result: 'success', action: 'daily',
                });
            } catch (e: any) {
                logOnce('daily_error', `雪乡围炉自动领取有福同享每日福利失败: ${e?.message || e}`, { result: 'error', action: 'daily' });
            }
            await sleep(WINTER_WISH_TASK_SPACER_MS);
        }

        // 3. 免费祈愿券自动祈愿（单抽 10 张，十抽 100 张；每轮最多 3 批）
        let ticketBalance = Number(activity.wish?.ticketBalance) || 0;
        const dailyLimit = Number(activity.wish?.dailyLimit) || 0;
        const dailyWishCount = Number(activity.wish?.dailyWishCount) || 0;
        let remainingDraws = dailyLimit > 0 ? Math.max(0, dailyLimit - dailyWishCount) : 300;

        if (ticketBalance < TICKET_COST_PER_WISH || remainingDraws < 1) return;

        for (let batch = 0; batch < MAX_DRAW_BATCHES_PER_TICK; batch++) {
            const count = (ticketBalance >= TICKET_COST_PER_WISH * 10 && remainingDraws >= 10)
                ? 10
                : (ticketBalance >= TICKET_COST_PER_WISH && remainingDraws >= 1 ? 1 : 0);
            if (!count) break;
            if (batch > 0) await sleep(WINTER_WISH_TASK_SPACER_MS);
            try {
                const res = await drawWish(count);
                ticketBalance -= count * TICKET_COST_PER_WISH;
                remainingDraws -= count;
                log('活动', `雪乡围炉自动祈愿 ${count} 次（消耗 ${count * TICKET_COST_PER_WISH} 张券）${formatRewards(res)}`, {
                    module: 'activity', event: '雪乡围炉自动', result: 'success', action: 'draw', count,
                });
                if (res?.activity?.wish) {
                    ticketBalance = Number(res.activity.wish.ticketBalance) || 0;
                    const nextLimit = Number(res.activity.wish.dailyLimit) || 0;
                    const nextUsed = Number(res.activity.wish.dailyWishCount) || 0;
                    remainingDraws = nextLimit > 0 ? Math.max(0, nextLimit - nextUsed) : remainingDraws;
                }
            } catch (e: any) {
                logOnce('draw_error', `雪乡围炉自动祈愿失败: ${e?.message || e}`, { result: 'error', action: 'draw', count });
                break;
            }
        }
    }

    return { runWinterWishAutomation };
}

let winterWishAutomationInstance: any = null;
let winterWishLastIntervalMs = 0;

function startWinterWishTimer(scheduler: any, isReady: () => boolean): void {
    if (!isReady()) return;
    const { getAutomation } = require('../models/store');
    if (getAutomation()?.winter_wish_auto !== true) {
        scheduler.clear('winter_wish_initial');
        scheduler.clear('winter_wish_interval');
        winterWishLastIntervalMs = 0;
        return;
    }
    if (typeof scheduler.has === 'function' && scheduler.has('winter_wish_interval') && winterWishLastIntervalMs === WINTER_WISH_CHECK_INTERVAL_MS) return;
    scheduler.clear('winter_wish_initial');
    scheduler.clear('winter_wish_interval');
    winterWishLastIntervalMs = WINTER_WISH_CHECK_INTERVAL_MS;
    const runTick = async () => {
        if (!isReady()) return;
        const automation = getAutomation() || {};
        if (automation.winter_wish_auto !== true) return;
        const { runExclusiveAutomationTask } = require('./automation-lock');
        const { runWithRequestClass } = require('../utils/request-priority');
        const { log, getServerTimeSec } = require('../utils/utils');
        if (!winterWishAutomationInstance) {
            const { getWinterWishActivity, drawWinterWish } = require('./activity-center');
            const { operateShareRewardActivity } = require('./share-reward-activity');
            winterWishAutomationInstance = createWinterWishAutomation({
                getActivity: getWinterWishActivity,
                drawWish: drawWinterWish,
                operateShare: operateShareRewardActivity,
                getServerTimeSec,
                log,
            });
        }
        await runExclusiveAutomationTask('winter_wish_auto', async () => {
            if (!isReady()) return;
            await runWithRequestClass('farm', async () => {
                try {
                    await winterWishAutomationInstance.runWinterWishAutomation(true);
                } catch (e: any) {
                    log('活动', `雪乡围炉自动任务异常: ${e?.message || e}`, {
                        module: 'activity', event: '雪乡围炉自动', result: 'error',
                    });
                }
            });
        });
    };
    scheduler.setTimeoutTask('winter_wish_initial', WINTER_WISH_INITIAL_DELAY_MS, () => { runTick().catch(() => null); });
    scheduler.setIntervalTask('winter_wish_interval', WINTER_WISH_CHECK_INTERVAL_MS, () => { runTick().catch(() => null); }, { phaseMs: WINTER_WISH_CHECK_PHASE_MS });
}

module.exports = {
    createWinterWishAutomation,
    startWinterWishTimer,
    WINTER_WISH_CHECK_INTERVAL_MS,
    WINTER_WISH_TASK_SPACER_MS,
    WINTER_WISH_SHARE_ACTIVITY_ID,
    TICKET_COST_PER_WISH,
    MAX_DRAW_BATCHES_PER_TICK,
};
