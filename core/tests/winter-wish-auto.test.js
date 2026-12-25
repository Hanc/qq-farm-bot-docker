const test = require('node:test');
const assert = require('node:assert/strict');
const { createWinterWishAutomation, TICKET_COST_PER_WISH } = require('../dist/services/winter-wish-auto');
const winterWishService = require('../dist/services/activity-center/winter-wish');

test('winter wish ticket cost is 10 per single draw', () => {
    assert.equal(TICKET_COST_PER_WISH, 10);
    assert.equal(winterWishService.TICKET_COST_PER_WISH, 10);
});

test('skips when disabled or activity inactive', async () => {
    let calls = 0;
    const auto = createWinterWishAutomation({
        getActivity: async () => ({ active: false, wish: { ticketBalance: 100 }, share: {} }),
        drawWish: async () => { calls++; },
        operateShare: async () => { calls++; },
        getServerTimeSec: () => 1798190000,
        log: () => {},
        sleep: async () => {},
    });
    await auto.runWinterWishAutomation(false);
    await auto.runWinterWishAutomation(true);
    assert.equal(calls, 0);
});

test('does not draw when fewer than 10 tickets remain', async () => {
    const draws = [];
    const auto = createWinterWishAutomation({
        getActivity: async () => ({
            active: true,
            wish: { ticketBalance: 9, dailyLimit: 300, dailyWishCount: 0 },
            share: { canClaimMilestones: false, dailyReward: 0, dailyRewardClaimed: true },
        }),
        drawWish: async (count) => { draws.push(count); return {}; },
        operateShare: async () => ({}),
        getServerTimeSec: () => 1798190000,
        log: () => {},
        sleep: async () => {},
    });
    await auto.runWinterWishAutomation(true);
    assert.deepEqual(draws, []);
});

test('claims share rewards and prefers 10x draw then 1x draw within ticket budget', async () => {
    const ops = [];
    let balance = 115;
    let used = 0;
    const auto = createWinterWishAutomation({
        getActivity: async () => ({
            active: true,
            wish: { ticketBalance: balance, dailyLimit: 300, dailyWishCount: used },
            share: { canClaimMilestones: true, dailyReward: 5, dailyRewardClaimed: false },
        }),
        drawWish: async (count) => {
            ops.push(`draw:${count}`);
            balance -= count * 10;
            used += count;
            return {
                rewards: [{ name: '星尘', count: 10 }],
                activity: { wish: { ticketBalance: balance, dailyLimit: 300, dailyWishCount: used } },
            };
        },
        operateShare: async (activityId, action) => {
            ops.push(`share:${activityId}:${action}`);
            return { rewards: [{ name: '祈愿券', count: 1 }] };
        },
        getServerTimeSec: () => 1798190000,
        log: () => {},
        sleep: async () => {},
    });
    await auto.runWinterWishAutomation(true);
    assert.deepEqual(ops, [
        'share:2026122204:milestones',
        'share:2026122204:daily',
        'draw:10',
        'draw:1',
    ]);
    assert.equal(balance, 5);
    assert.equal(used, 11);
});

test('respects dailyLimit cap when drawing', async () => {
    const draws = [];
    let balance = 200;
    let used = 295;
    const auto = createWinterWishAutomation({
        getActivity: async () => ({
            active: true,
            wish: { ticketBalance: balance, dailyLimit: 300, dailyWishCount: used },
            share: { canClaimMilestones: false, dailyReward: 0, dailyRewardClaimed: true },
        }),
        drawWish: async (count) => {
            draws.push(count);
            balance -= count * 10;
            used += count;
            return {
                rewards: [],
                activity: { wish: { ticketBalance: balance, dailyLimit: 300, dailyWishCount: used } },
            };
        },
        operateShare: async () => ({}),
        getServerTimeSec: () => 1798190000,
        log: () => {},
        sleep: async () => {},
    });
    await auto.runWinterWishAutomation(true);
    assert.deepEqual(draws, [1, 1, 1]);
    assert.equal(used, 298);
});
