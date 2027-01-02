const test = require('node:test');
const assert = require('node:assert/strict');
const { FarmCare } = require('../dist/services/farm/care');
const status = {empty:[], dead:[], harvestable:[], needWater:[1], needBug:[], needWeed:[], needInteractionCleanup:[]};
const land = {id:1,plant:{id:100,season:1,phases:[{begin_time:100}]}};
test('care reacts to changed needs, season, recovery and account independently', () => {
    const logs = [];
    const c = new FarmCare((msg,warn) => logs.push(warn));
    const step = (now, reason, l=land, owner='a') => {
        const p = c.observe(owner,[l],status,now);
        const ok = p.allow('照料',1,reason);
        p.finish();
        return ok;
    };
    assert.ok(step(0,'water'));
    assert.ok(!step(2000,'water'));
    assert.ok(step(3000,'bugs'));
    assert.ok(step(4000,'bugs',{...land,plant:{...land.plant,season:2}}));
    assert.ok(step(5000,'bugs',land,'b'));
    c.observe('b',[land],status,5100).finish();
    assert.ok(step(5300,'bugs',land,'b'));
    assert.deepEqual(logs,[false,false]);
});
test('care periodic check, repeated observations back off and report, partial snapshots held', () => {
    const logs = [];
    const c = new FarmCare((m,w)=>logs.push([m,w]),5);
    const action = t => c.observe('a',[land],status,t).allow('照料',1);
    assert.ok(action(0));assert.ok(action(15000));assert.ok(!action(30000));
    assert.ok(action(45000));assert.ok(!action(50000));
    assert.equal(logs.filter(v=>v[1]).length,1);
    const p = c.observe('a',[land,{id:2,plant:{id:101,season:1,phases:[{begin_time:100}]}}],{...status,empty:[1],needWater:[1,2]},300000);
    assert.equal(p.corrupt,false);
    assert.ok(p.unsafe.has(1));
    assert.ok(!p.allow('收获',1));
    assert.ok(p.allow('照料',2));
    assert.equal(logs.filter(v=>!v[1]).length,2);
    const dup = c.observe('a',[land,land],status,300100);
    assert.equal(dup.corrupt,true);
    assert.ok(!dup.allow('照料',1));
});
test('scheduler uses existing switches and manual override; no external requests', async () => {
    const calls = [];
    let auto = {farm:true, farm_care:true, skip_own_weed_bug:false, fertilizer:'none'};
    const savedCache = new Map();
    const schedulerId = require.resolve('../dist/services/farm/scheduler');
    const stub = (file, props) => {
        const id = require.resolve('../dist/'+file);
        if (!savedCache.has(id)) savedCache.set(id, require.cache[id]);
        require.cache[id] = {id,loaded:true,exports:props};
    };
    const {EventEmitter}=require('node:events');
    let gid=42,onRead=()=>{},onCare=()=>{},upgrades=[];
    try {
        stub('utils/network',{getUserState:()=>({gid}),networkEvents:new EventEmitter()});
        stub('models/store',{getAutomation:()=>auto,isAutomationOn:k=>!!auto[k]});
        stub('services/farm/api',{
            getAllLands:async()=>{onRead();return {lands:[land]}},
            farming:async ids=>{calls.push(ids);onCare()},
            upgradeLand:async id=>{upgrades.push(id);return {}},
        });
        stub('services/farm/land-analysis',{analyzeLands:()=>({...status,growing:[1],unlockable:[],upgradable:[1]}),getCleanableFarmSocialEventItemIds:()=>[]});
        stub('services/friend/visit-strategy',{inFarmQuietHours:()=>false});
        stub('services/stats',{recordOperation:()=>{}});
        stub('services/farm/ripening',{isRipeningOnlyMode:()=>false});
        stub('services/mall',{});
        stub('services/farm/planting',{getRemainingPlantDelayMs:()=>0});
        delete require.cache[schedulerId];
        const {checkFarm,runFarmOperation}=require(schedulerId);
        await checkFarm(); await checkFarm();
        assert.deepEqual(calls,[[1]]);
        auto.skip_own_weed_bug=true;
        await checkFarm();
        assert.equal(calls.length,1);
        await runFarmOperation('clear',1);
        assert.equal(calls.length,2);
        auto.farm=false;
        await checkFarm();
        assert.equal(calls.length,2);
        auto={...auto,farm:true,skip_own_weed_bug:false,land_upgrade:true,farm_care:false};
        onRead=()=>{gid=43};
        await checkFarm();
        assert.equal(calls.length,2,'stale snapshot cannot cross accounts');
        onRead=()=>{};
        onCare=()=>{auto.farm=false};
        await checkFarm();
        assert.equal(calls.length,3);
        assert.deepEqual(upgrades,[],'disabled during care must not upgrade');
    } finally {
        for (const [id, entry] of savedCache.entries()) {
            if (entry) require.cache[id] = entry; else delete require.cache[id];
        }
        delete require.cache[schedulerId];
    }
});
