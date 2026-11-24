// D54：空闲自动停止的判定逻辑（纯函数，便于测试）。
export const IDLE_LIMIT_MS = 20 * 60 * 1000;
export const CHECK_EVERY_MS = 60 * 1000;
/** 两次检查间隔远超预期时，视为电脑休眠后唤醒，重新计时。 */
export const SLEEP_GAP_MS = 3 * 60 * 1000;

/**
 * @param {{ baseline: number, lastTick: number }} state  baseline：最近一次“在用”的参照时间
 * @param {{ now: number, lastSeen: number | null, backing: boolean, limitMs?: number }} input
 * @returns {{ state: { baseline: number, lastTick: number }, stop: boolean, reason: string }}
 */
export function evaluateIdle(state, { now, lastSeen, backing, limitMs = IDLE_LIMIT_MS }) {
  let baseline = state.baseline;
  let reason = "active";
  if (now - state.lastTick > SLEEP_GAP_MS) {
    baseline = now;
    reason = "woke";
  }
  if (lastSeen !== null && lastSeen > baseline && lastSeen <= now) baseline = lastSeen;
  const next = { baseline, lastTick: now };
  if (reason === "woke") return { state: next, stop: false, reason };
  if (now - baseline < limitMs) return { state: next, stop: false, reason: "active" };
  if (backing) return { state: next, stop: false, reason: "backing" };
  return { state: next, stop: true, reason: "idle" };
}
