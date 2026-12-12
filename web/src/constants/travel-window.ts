/**
 * 川蜀纪行 · 宠物旅行活动窗口（服务端 UTC+8 秒级时间戳）。
 * 与 core/src/config/travel-activity-window.ts 保持一致：2026-12-11 ~ 2027-01-09。
 * 前端只用来决定设置页是否展示自动化开关，真正的排程拦截在后端。
 */
export const TRAVEL_ACTIVITY_BEGIN_SEC = 1796954400
export const TRAVEL_ACTIVITY_END_SEC = 1799510399

export function isTravelWindowOpen(nowMs: number): boolean {
  const nowSec = Math.floor(nowMs / 1000)
  return nowSec >= TRAVEL_ACTIVITY_BEGIN_SEC && nowSec <= TRAVEL_ACTIVITY_END_SEC
}
