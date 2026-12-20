const assert = require('node:assert/strict');
const test = require('node:test');

test('getSeedActivityIds 从 ItemInfo 自动识别活动种子关联活动 ID', () => {
    const { getSeedActivityIds } = require('../dist/config/gameConfig');

    // 黑布林种子（琼酿换万金 2026121702）
    assert.deepEqual(getSeedActivityIds(20017), ['2026121702']);
    // 红薯种子（同时有 activity_id 与 sell_cond）
    const sweetPotatoIds = getSeedActivityIds(20307);
    assert.ok(sweetPotatoIds.includes('2026110708'));
    assert.ok(sweetPotatoIds.includes('2026111708'));
    // 小红花种子（仅有 activity_id）
    assert.deepEqual(getSeedActivityIds(20883), ['2026090901']);
    // 普通白萝卜种子返回空数组
    assert.deepEqual(getSeedActivityIds(20002), []);
});

test('selectActiveActivityBagSeeds 仅优先进行中活动种子、过滤过期/黑名单/等级不足，并按结束时间排序', () => {
    const { selectActiveActivityBagSeeds } = require('../dist/services/farm/planting');
    const nowSec = 1797600000;
    const windows = [
        { id: '2026121702', beginTime: nowSec - 3600, endTime: nowSec + 86400 }, // 琼酿换万金进行中（明天结束）
        { id: '2026090901', beginTime: nowSec - 3600, endTime: nowSec + 3600 },  // 小红花进行中（1小时后结束，更紧迫）
        { id: '2026081202', beginTime: nowSec - 99999, endTime: nowSec - 100 },  // 青梅已结束
    ];
    const bagSeeds = [
        { seedId: 20002, name: '白萝卜', count: 50, requiredLevel: 1 },
        { seedId: 20017, name: '黑布林', count: 24, requiredLevel: 41 },
        { seedId: 20883, name: '小红花', count: 10, requiredLevel: 21 },
        { seedId: 21221, name: '青梅', count: 15, requiredLevel: 21 },
    ];

    // Lv50：选中进行中的小红花（先结束）和黑布林，跳过普通白萝卜和已过期的青梅
    const selected = selectActiveActivityBagSeeds(bagSeeds, windows, { level: 50, blacklist: [], nowSec });
    assert.deepEqual(selected.map(s => s.seedId), [20883, 20017]);

    // Lv30：黑布林需要 Lv41，被过滤，只剩小红花
    const lowLevel = selectActiveActivityBagSeeds(bagSeeds, windows, { level: 30, blacklist: [], nowSec });
    assert.deepEqual(lowLevel.map(s => s.seedId), [20883]);

    // 黑名单命中小红花：只剩黑布林
    const blacklisted = selectActiveActivityBagSeeds(bagSeeds, windows, { level: 50, blacklist: [20883], nowSec });
    assert.deepEqual(blacklisted.map(s => s.seedId), [20017]);
});
