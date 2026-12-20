export const QINGMEI_START_MS = 1797573600 * 1000
export const QINGMEI_END_MS = 1798214399 * 1000

export function isQingMeiWindowOpen(nowMs = Date.now()): boolean {
  return nowMs >= QINGMEI_START_MS && nowMs <= QINGMEI_END_MS
}
