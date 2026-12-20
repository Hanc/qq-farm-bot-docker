const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const protobuf = require('protobufjs');

const hex = (value) => Buffer.from(String(value || ''), 'hex');

test('GetLabInfo 回包解析 2026-12-18 抓包：剩余次数 3+3，重置时间戳与等级标记', async () => {
    const root = new protobuf.Root();
    await root.load(path.join(__dirname, '../src/proto/ranchlabpb.proto'), { keepCase: true });
    const replyType = root.lookupType('gamepb.ranchlabpb.GetLabInfoReply');
    const reply = replyType.decode(hex('0a0d100320033080d8b9a1a9344801'));
    assert.equal(reply.info.length, 1);
    const info = reply.info[0];
    assert.equal(Number(info.field_2), 3);
    assert.equal(Number(info.field_4), 3);
    assert.equal(Number(info.reset_time_ms), 1797782400000);
    assert.equal(Number(info.field_9), 1);
    // 界面显示剩余培育次数 6/6：field_2 + field_4 = 6
    assert.equal(Number(info.field_2) + Number(info.field_4), 6);

    // 同步验证资源目录中的 proto 已包含 ranchlabpb
    const fs = require('node:fs');
    const source = fs.readFileSync(path.join(__dirname, '../src/utils/proto.ts'), 'utf8');
    assert.match(source, /ranchlabpb\.proto/);
    assert.match(source, /'ranchlabpb'/);
    assert.equal(root.lookupType('gamepb.ranchlabpb.GetLabInfoRequest').fieldsArray.length, 0);
});

test('selectLabAnimal 仅走松果+金券，优先闪耀图鉴未集齐且库存最少的动物', () => {
    const { selectLabAnimal } = require('../dist/services/ranch/lab');
    const { animalMap } = require('../dist/services/ranch/model');
    const { RANCH_AUTOMATION_DEFAULTS, normalizeRanchSetting } = require('../dist/config/ranch-automation');

    assert.equal(RANCH_AUTOMATION_DEFAULTS.ranch_lab, true);
    assert.equal(normalizeRanchSetting('ranch_lab', false), false);

    const shineAnimals = [...animalMap.values()].filter(a => Number(a.shine_item_id) > 0).slice(0, 3);
    assert.ok(shineAnimals.length >= 2);
    const [a1, a2] = shineAnimals;
    const f1 = Number(a1.product_item.id);
    const f2 = Number(a2.product_item.id);

    const mockAnimals = [
        { id: a1.id, shineItemId: a1.shine_item_id, costItems: [{ id: 1008, count: '1000' }, { id: 1007, count: '1080' }] },
        { id: a2.id, shineItemId: a2.shine_item_id, costItems: [{ id: 1008, count: '1000' }, { id: 1007, count: '2712' }] },
    ];
    // a1 已集齐 5 色，a2 仅 1 色 -> 选 a2
    const shinyProgress = new Map([
        [f1, { collectedColors: 5, unlocked: true }],
        [f2, { collectedColors: 1, unlocked: true }],
    ]);
    const bal = id => (id === 1008 ? 2000n : id === 1007 ? 5000n : 0n);
    assert.equal(selectLabAnimal(mockAnimals, shinyProgress, bal)?.id, a2.id);

    // 金券不足 2712 时，回退选 a1（1080）
    const tightGold = id => (id === 1008 ? 2000n : id === 1007 ? 1500n : 0n);
    assert.equal(selectLabAnimal(mockAnimals, shinyProgress, tightGold)?.id, a1.id);

    // 松果不足 1000 或点券方案均不自动选择
    const lowPine = id => (id === 1008 ? 999n : id === 1007 ? 5000n : 0n);
    assert.equal(selectLabAnimal(mockAnimals, shinyProgress, lowPine), null);
    const paidOnly = [
        { id: a1.id, shineItemId: a1.shine_item_id, costItems: [{ id: 1002, count: '30' }, { id: 1007, count: '1080' }] },
    ];
    assert.equal(selectLabAnimal(paidOnly, shinyProgress, bal), null);
});
