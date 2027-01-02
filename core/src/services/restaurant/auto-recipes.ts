import type { makeGuard } from './auto-budget';

type Guard = ReturnType<typeof makeGuard>;
type Operate = (action: string, payload: any) => Promise<any>;
export interface RecipeTrials {
    failed: number[][];
    matches: number[];
    known?: number[];
    requiredCount?: number;
    lastTrialAt?: number;
}

const PER_ROUND = 2;
const MAX_TRIALS = 3;
const MAX_INGREDIENTS = 4;
const INVALID_TRIAL_COUNT_CODE = 1054209;
const validId = (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const key = (ids: number[]) => [...ids].sort((a, b) => a - b).join(',');
const idsOf = (ids: any): number[] => Array.isArray(ids) ? [...new Set<number>(ids.map(Number).filter(validId))] : [];

function errorCode(cause: any): number {
    const direct = Number(cause?.code);
    if (Number.isSafeInteger(direct) && direct > 0) return direct;
    const match = String(cause?.message || cause || '').match(/code=(\d+)/);
    return match ? Number(match[1]) : 0;
}

function isInvalidTrialCountError(cause: any): boolean {
    const msg = String(cause?.message || cause || '');
    return errorCode(cause) === INVALID_TRIAL_COUNT_CODE || msg.includes('试配食材种类数错误');
}

// 菜谱目录是候选池，不是正确答案。只保留明确匹配项，下一轮补入没试过的食材。
function nextTrial(recipe: any, history: RecipeTrials, targetCountOverride?: number) {
    const pool = idsOf(recipe.ingredients);
    const previous = idsOf(recipe.trialProgress?.ingredientIds);
    const rejected = (ids: number[]) => history.failed.some(attempt => key(attempt) === key(ids));
    if (history.known && !rejected(history.known)) return history.known;
    const targetCount = Math.min(
        pool.length || MAX_INGREDIENTS,
        Math.max(1, targetCountOverride ?? history.requiredCount ?? MAX_INGREDIENTS),
    );
    if (!targetCountOverride && previous.length && previous.length <= targetCount && !rejected(previous)) return previous;
    if (history.known || history.failed.length >= MAX_TRIALS) return [];
    const used = new Set(history.failed.flat());
    const fresh = pool.filter(id => !used.has(id));
    const next = [...history.matches, ...fresh].slice(0, targetCount);
    if (next.length < targetCount) {
        const chosen = new Set(next);
        for (const id of pool) {
            if (chosen.has(id)) continue;
            next.push(id);
            chosen.add(id);
            if (next.length >= targetCount) break;
        }
    }
    return next.length && !rejected(next) ? next : [];
}

export async function autoResearchRecipes(snapshot: any, auto: any, guard: Guard, operate: Operate) {
    const quiet = (detail: string) => ({ changed: false, detail });
    if (snapshot.recipeError) return quiet('未读到菜谱进度，稍后再试');
    const recipes = snapshot.recipes || [];
    if (recipes.some((r: any) => r.status === 4 || r.researchRemainingSec > 0))
        return quiet('已有菜品研发中，不再试做或购买提示');
    // 两个名额轮转使用，缺报价或暂时买不起的高等级菜不能一直挡住其他菜。
    const lastTrial = (r: any) => guard.getTrials(r.recipeId)?.lastTrialAt ?? 0;
    const candidates = recipes.filter((r: any) => r.canResearch && !r.isSide && r.status === 1 && validId(r.recipeId))
        .sort((a: any, b: any) => lastTrial(a) - lastTrial(b) ||
            b.level - a.level || b.proficiency - a.proficiency || a.recipeId - b.recipeId);
    if (!candidates.length) return quiet('暂无可研发菜谱');

    const details: string[] = [];
    let attempts = 0;
    for (const recipe of candidates) {
        if (attempts >= PER_ROUND) break;
        const { recipeId, name, trialProgress } = recipe;
        const hintKey = `hint:${recipeId}`;
        const researchKey = `research:${recipeId}`;
        if (guard.isPending(hintKey) || guard.isPending(researchKey)) {
            details.push(`${name}：有待核对记录`);
            continue;
        }
        let history: RecipeTrials = guard.getTrials(recipeId) ?? { failed: [], matches: [] };
        let ingredientIds = nextTrial(recipe, history);
        const last = idsOf(trialProgress?.ingredientIds);
        // 提示与扣费由 guard 一起落盘，旧快照或重启不会再次购买同一提示。
        if (!history.known && trialProgress?.canReveal === true && auto.restaurant_auto_reveal_hint === true &&
            (!last.length || history.failed.some(attempt => key(attempt) === key(last)))) {
            const hint = await guard.perform({
                key: hintKey, label: `查看配方：${name}`, amount: 0, currency: 1034,
            }, () => operate('revealRecipe', { recipeId }));
            if (hint) {
                history = guard.getTrials(recipeId)!;
                if (history.known?.length) history.requiredCount = history.known.length;
                ingredientIds = nextTrial(recipe, history);
                details.push(`${name}：已查看配方`);
            }
        }
        if (!ingredientIds.length) {
            details.push(`${name}：没有新的试配组合，请核对配方或提示权限`);
            continue;
        }

        let probeCount = history.requiredCount || ingredientIds.length;
        let trialResult: any = null;
        let countMismatch = false;
        while (true) {
            try {
                ({ trialResult } = await operate('trial', { recipeId, ingredientIds }));
                break;
            } catch (err: any) {
                if (isInvalidTrialCountError(err) && !history.requiredCount && probeCount > 1) {
                    // 低/中等级菜品可能只需 2~3 种食材；遇到 1054209 自动递减数量重探，不计入失败组合。
                    probeCount -= 1;
                    const next = nextTrial(recipe, history, probeCount);
                    if (!next.length) {
                        countMismatch = true;
                        break;
                    }
                    ingredientIds = next;
                    continue;
                }
                if (isInvalidTrialCountError(err)) {
                    countMismatch = true;
                    break;
                }
                throw err;
            }
        }
        if (countMismatch || !trialResult) {
            details.push(`${name}：试配食材数量不匹配`);
            continue;
        }

        attempts++;
        history.lastTrialAt = Date.now();
        // 未触发 1054209 说明本次提交的食材种类数已被服务端认可。
        if (ingredientIds.length >= 1 && ingredientIds.length <= MAX_INGREDIENTS) {
            history.requiredCount = ingredientIds.length;
        }
        if (!trialResult.matched) {
            const matched = new Set<number>((trialResult.slots || []).filter((slot: any) => slot.match === true)
                .map((slot: any) => Number(slot.ingredient_id)));
            history.matches = ingredientIds.filter(id => matched.has(id));
            history.failed.push(ingredientIds);
            guard.saveTrials(recipeId, history);
            details.push(`${name}：试做未匹配，已记录该组合`);
            continue;
        }
        history.known = ingredientIds;
        guard.saveTrials(recipeId, history);
        const cost = trialResult.researchCost;
        if (Number(cost?.id) !== 1034 || !Object.hasOwn(cost, 'count') || !/^\d+$/.test(String(cost.count)) ||
            !Number.isSafeInteger(Number(cost.count))) {
            details.push(`${name}：没有有效的美食金币报价`);
            continue;
        }
        const done = await guard.perform({
            key: researchKey, label: `研发${name}`, currency: 1034, amount: Number(cost.count),
        }, () => operate('research', { recipeId }));
        if (done) {
            details.push(`研发${name}(Lv.${recipe.level})`);
            break;
        }
        details.push(`${name}：余额、预算或消费保护限制`);
    }
    return { changed: attempts > 0, detail: details.join('；') };
}
