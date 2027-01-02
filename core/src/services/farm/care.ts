// Per account worker. Decisions use the worker's existing land snapshot, never a second polling loop.
type Attempt = { key: string; until: number; attempts: number };
type Notice = (message: string, warning: boolean) => void;
export class FarmCare {
    private attempts = new Map<string, Attempt>();
    private warnings = new Map<string, number>();
    private nextCheck = 0;
    private owner = '';
    constructor(private notify: Notice, private minutes = Number(process.env.FARM_CARE_MINUTES) || 15) {}
    reset() {
        this.attempts.clear();
        this.warnings.clear();
        this.nextCheck = 0;
        this.owner = '';
    }
    warn(key: string, message: string, now = Date.now()) {
        if ((this.warnings.get(key) || 0) > now) return;
        this.warnings.set(key, now + 300000);
        this.notify(message, true);
    }
    observe(owner: string, lands: any[], status: any, now = Date.now()) {
        if (owner !== this.owner) { this.reset(); this.owner = owner; }
        const byId = new Map<number, any>();
        const unsafe = new Set<number>();
        let corrupt = false;
        for (const land of lands) {
            const id = Number(land.id);
            if (!Number.isSafeInteger(id) || id <= 0 || byId.has(id)) {
                corrupt = true;
                unsafe.add(id);
            }
            byId.set(id, land);
        }
        // Missing phase data can mean a partial snapshot, not an empty field.
        for (const id of status.empty) {
            if (Number(byId.get(id)?.plant?.id) > 0) unsafe.add(id);
        }
        if (unsafe.size) this.warn('partial', `地块编号重复或作物阶段不明，暂停相关操作待确认：${[...unsafe].join(',')}`, now);
        const active = new Set<string>();
        const allow = (action: string, id: number, reason = '') => {
            if (unsafe.has(id) || !byId.has(id)) return false;
            const tag = action + ':' + id;
            active.add(tag);
            const p = byId.get(id).plant;
            const key = [p?.id,p?.season,p?.phases?.[0]?.begin_time,reason].join('/');
            const old = this.attempts.get(tag);
            const same = old?.key === key;
            if (same && old.until > now) return false;
            const attempts = same ? old.attempts + 1 : 1;
            if (attempts >= 3) this.warn(tag, `土地#${id} 连续${attempts}次观察到相同${action}需求，已延长复查间隔，请核对状态。`, now);
            const delay = Math.min(300000, 15000 * 2 ** Math.min(attempts - 1, 5));
            this.attempts.set(tag, {key, attempts, until: now + delay});
            return true;
        };
        if (now >= this.nextCheck) {
            this.nextCheck = now + Math.max(5, Math.min(120, this.minutes || 15)) * 60000;
            const care = new Set([...status.needWater,...status.needBug,...status.needWeed,...status.needInteractionCleanup]);
            this.notify(`日常自检：成熟 ${status.harvestable.length}，待照料 ${care.size}，枯地 ${status.dead.length}，空地 ${status.empty.length}，待确认 ${unsafe.size}。`, false);
        }
        return {allow, unsafe, corrupt, finish: () => {
            for (const key of this.attempts.keys()) if (!active.has(key)) this.attempts.delete(key);
        }};
    }
}
