const { test } = require('node:test');
const assert = require('node:assert/strict');
const protobuf = require('protobufjs');

test('餐厅 state.readSnapshot 对未解锁功能(1054428/1054347/1054101)静默跳过且不打 logWarn', async () => {
    const warnings = [];
    const transportPath = require.resolve('../dist/services/restaurant/transport');
    const utilsPath = require.resolve('../dist/utils/utils');
    const careerPath = require.resolve('../dist/services/career');
    const statePath = require.resolve('../dist/services/restaurant/state');
    const networkPath = require.resolve('../dist/utils/network');

    const origTransport = require.cache[transportPath];
    const origUtils = require.cache[utilsPath];
    const origCareer = require.cache[careerPath];
    const origNetwork = require.cache[networkPath];

    try {
        const realUtils = require(utilsPath);
        require.cache[utilsPath] = {
            id: utilsPath,
            filename: utilsPath,
            loaded: true,
            exports: { ...realUtils, logWarn: (...args) => warnings.push(args) },
        };
        require.cache[careerPath] = {
            id: careerPath,
            filename: careerPath,
            loaded: true,
            exports: { getRestaurantCareerInfo: async () => null },
        };
        const realNetwork = require(networkPath);
        require.cache[networkPath] = {
            id: networkPath,
            filename: networkPath,
            loaded: true,
            exports: { ...realNetwork, getUserState: () => ({ gid: 12345 }) },
        };
        require.cache[transportPath] = {
            id: transportPath,
            filename: transportPath,
            loaded: true,
            exports: {
                inScene: fn => fn(),
                rpc: async (route) => {
                    if (route === 'get') return { restaurant: { profile: { name: '香格里拉', level: 1 } } };
                    if (route === 'buildInventory') throw new Error('gamepb.restaurantpb.RestaurantBuildService.GetBuildInventory 错误: code=1054428 装修功能未解锁');
                    if (route === 'furnitureLimits') throw new Error('gamepb.restaurantpb.RestaurantBuildService.GetFurnitureLimits 错误: code=1054428 装修功能未解锁');
                    if (route === 'candidates') throw new Error('gamepb.restaurantpb.RestaurantStaffService.GetStaffCandidates 错误: code=1054347 员工功能未解锁');
                    if (route === 'hostLearners') throw new Error('gamepb.restaurantpb.RestaurantStudyService.GetHostLearners 错误: code=1054101 偷师功能未开放');
                    if (route === 'bag') throw new Error('网络抖动超时');
                    return {};
                },
            },
        };
        delete require.cache[statePath];
        const { readSnapshot } = require(statePath);

        await readSnapshot('personal');
        assert.equal(warnings.length, 1, '只有非未解锁的普通读取失败才应打告警');
        assert.match(String(warnings[0][1]), /餐厅仓库读取失败：网络抖动超时/);

        warnings.length = 0;
        await readSnapshot('work');
        assert.equal(warnings.length, 0, '员工未解锁(1054347)不应打告警');
    } finally {
        if (origTransport) require.cache[transportPath] = origTransport; else delete require.cache[transportPath];
        if (origUtils) require.cache[utilsPath] = origUtils; else delete require.cache[utilsPath];
        if (origCareer) require.cache[careerPath] = origCareer; else delete require.cache[careerPath];
        if (origNetwork) require.cache[networkPath] = origNetwork; else delete require.cache[networkPath];
        delete require.cache[statePath];
    }
});

test('milk-tea.proto GrowthFundPendingGift.gift_id 为 string，含 f12 实机形态时正常解码', async () => {
    const { loadProto, types } = require('../dist/utils/proto');
    await loadProto();
    const ActivityBodyGrowthFund = types.ActivityListReply.root.lookupType('gamepb.activitypb.ActivityBodyGrowthFund');

    const pendingGiftBytes = protobuf.Writer.create()
        .uint32((1 << 3) | 2).string('gift_6f1234567890abcdef1234567890')
        .uint32((5 << 3) | 0).int64(1798650000)
        .uint32((6 << 3) | 2).string('note')
        .uint32((7 << 3) | 0).int32(1)
        .uint32((8 << 3) | 0).int32(1)
        .uint32((9 << 3) | 0).int64(1220537209)
        .finish();
    const fundBytes = protobuf.Writer.create()
        .uint32((1 << 3) | 0).bool(true)
        .uint32((5 << 3) | 0).int32(8)
        .uint32((12 << 3) | 2).bytes(pendingGiftBytes)
        .finish();

    const decoded = ActivityBodyGrowthFund.decode(fundBytes);
    assert.equal(decoded.pending_gifts.length, 1);
    assert.equal(decoded.pending_gifts[0].gift_id, 'gift_6f1234567890abcdef1234567890');
});

test('travel.buyTravelFood 在网关 error_code=0 且回包非 BuyGoodsReply 结构时平稳降级成功', async () => {
    const { loadProto, types } = require('../dist/utils/proto');
    await loadProto();
    const { createTravelService, CATALOG_NAME } = require('../dist/services/activity-center/travel');
    const { getActivityData } = require('../dist/config/activity-data-store');
    const catalog = getActivityData(CATALOG_NAME);
    const goodsId = String(catalog.foods.find(f => f.shop?.goods_id).shop.goods_id);

    // 构造非法 wire type 6 的 bytes 复现线上 invalid wire type 6 报错
    const malformedBody = Buffer.from([0x16, 0x01, 0x02, 0x03]);
    const service = createTravelService({
        types,
        sendMsgAsync: async (_svc, method) => {
            assert.equal(method, 'BuyGoods');
            return { body: malformedBody, meta: { error_code: 0 } };
        },
        getBag: async () => ({}),
        getBagItems: () => [],
        getServerTimeSec: () => 1798500000,
        int64String: v => String(v ?? ''),
        int64Number: v => Number(v ?? 0),
        itemDto: x => x,
        businessError: (code, msg) => Object.assign(new Error(msg), { code }),
        serializeMutation: fn => fn(),
    });

    const result = await service.buyTravelFood(undefined, goodsId, 1);
    assert.equal(result.ok, true);
    assert.equal(result.goodsId, goodsId);
    assert.equal(result.count, 1);
    assert.equal(result.decodeFallback, true);
});

test('runRestaurantAutomation 将整轮合并在单次 transport.inScene 内并抑制紧随的重复领取', async () => {
    const autoPath = require.resolve('../dist/services/restaurant-automation');
    const transportPath = require.resolve('../dist/services/restaurant/transport');
    const restaurantPath = require.resolve('../dist/services/restaurant');
    const storePath = require.resolve('../dist/models/store');
    const networkPath = require.resolve('../dist/utils/network');
    const saved = {
        transport: require.cache[transportPath],
        restaurant: require.cache[restaurantPath],
        store: require.cache[storePath],
        network: require.cache[networkPath],
    };
    let inSceneDepth = 0;
    let sceneEnters = 0;
    try {
        require.cache[transportPath] = {
            id: transportPath, filename: transportPath, loaded: true,
            exports: {
                inScene: async (fn) => {
                    if (inSceneDepth === 0) sceneEnters++;
                    inSceneDepth++;
                    try { return await fn(); } finally { inSceneDepth--; }
                },
                rpc: async () => ({}),
            },
        };
        require.cache[restaurantPath] = {
            id: restaurantPath, filename: restaurantPath, loaded: true,
            exports: {
                getRestaurantState: async () => ({ exists: true, info: { level: 1 }, social: { trashes: [], socialItems: [] }, bag: { items: [] } }),
                operateRestaurant: async () => ({ completed: 0 }),
            },
        };
        const auto = { restaurant_auto_enabled: true, restaurant_auto_task: true, restaurant_auto_activity_claim: false, restaurant_auto_mall_daily_welfare: false, restaurant_auto_mall_opening_share: false };
        require.cache[storePath] = {
            id: storePath, filename: storePath, loaded: true,
            exports: { getAutomation: () => auto },
        };
        require.cache[networkPath] = {
            id: networkPath, filename: networkPath, loaded: true,
            exports: { getWs: () => ({}), getUserState: () => ({ gid: 12345 }), networkEvents: { on() {} } },
        };
        delete require.cache[autoPath];
        const { runRestaurantAutomation, runRestaurantClaimPass, scheduleRestaurantClaimPass, startRestaurantTimer } = require(autoPath);
        await runRestaurantAutomation();
        assert.equal(sceneEnters, 1, '整轮自动化应仅执行一次外层进场合并场景切换');
        scheduleRestaurantClaimPass(0);
        await new Promise(resolve => setTimeout(resolve, 30));
        assert.equal(sceneEnters, 1, '刚跑完一整轮后 scheduleRestaurantClaimPass 应受冷却抑制不立即重跑');
        startRestaurantTimer({ clear() {}, has() { return false; } }, () => false);
        await runRestaurantClaimPass();
        assert.equal(sceneEnters, 2, '轻量领取轮次也应合并在单次外层进场内');
    } finally {
        if (saved.transport) require.cache[transportPath] = saved.transport; else delete require.cache[transportPath];
        if (saved.restaurant) require.cache[restaurantPath] = saved.restaurant; else delete require.cache[restaurantPath];
        if (saved.store) require.cache[storePath] = saved.store; else delete require.cache[storePath];
        if (saved.network) require.cache[networkPath] = saved.network; else delete require.cache[networkPath];
        delete require.cache[autoPath];
    }
});

test('autoResearchRecipes 遇 code=1054209 自动递减食材数探测并持久化 requiredCount', async () => {
    const { autoResearchRecipes } = require('../dist/services/restaurant/auto-recipes');
    const savedTrials = {};
    const trialLengths = [];
    const actions = [];
    const guard = {
        getTrials: id => savedTrials[id],
        saveTrials: (id, data) => { savedTrials[id] = JSON.parse(JSON.stringify(data)); },
        isPending: () => false,
        perform: async (_meta, fn) => { await fn(); return { ok: true }; },
    };
    const snapshot = {
        recipes: [{
            recipeId: 1901001,
            name: '酸辣土豆丝',
            level: 1,
            status: 1,
            canResearch: true,
            isSide: false,
            proficiency: 0,
            ingredients: [40001, 40002, 40003, 40004, 40005, 40006, 40007, 40008, 40009, 40010],
            trialProgress: { failCount: 0, canReveal: false, ingredientIds: [] },
        }],
    };
    const operate = async (action, payload) => {
        actions.push(action);
        if (action === 'trial') {
            trialLengths.push(payload.ingredientIds.length);
            if (payload.ingredientIds.length !== 2) {
                throw new Error('gamepb.restaurantpb.RestaurantRecipeService.TrialRecipe 错误: code=1054209 试配食材种类数错误、ID 无效或重复');
            }
            return {
                trialResult: {
                    matched: true,
                    slots: payload.ingredientIds.map(id => ({ ingredient_id: id, match: true })),
                    researchCost: { id: 1034, count: 100 },
                },
            };
        }
        return { ok: true };
    };
    const result = await autoResearchRecipes(snapshot, {}, guard, operate);
    assert.deepEqual(trialLengths, [4, 3, 2], '应从 4 递减探测至 2 种食材成功');
    assert.equal(savedTrials[1901001].requiredCount, 2);
    assert.equal(savedTrials[1901001].failed.length, 0, '1054209 探测不应计入失败组合');
    assert.ok(actions.includes('research'), '探测匹配后应继续发起研发');
    assert.equal(result.changed, true);
    assert.match(result.detail, /研发酸辣土豆丝/);
});
