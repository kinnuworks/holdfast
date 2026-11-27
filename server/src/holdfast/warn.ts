// The one thing allowed to interrupt a meeting: time to liquidation at the current pace.
// Frozen as committed in evidence/EVAL_PLAN.md (9614dad): warn when the time to liquidation
// at the average pace of the last 5 closed minutes is 10 minutes or less, or when the mark
// is within 1% of the liquidation price.

export const PACE_WINDOW_MIN = 5
export const WARN_MINUTES = 10
export const WARN_DISTANCE = 0.01

export type Warning = { minutes: number | null; distance: number }

/** closes: the last closed 1-minute mark-price closes, oldest first (at least 6). */
export function liquidationWarning(side: 1 | -1, liq: number, closes: number[]): Warning | null {
  if (!(liq > 0) || closes.length < PACE_WINDOW_MIN + 1) return null
  const recent = closes.slice(-(PACE_WINDOW_MIN + 1))
  const now = recent[recent.length - 1]
  const distance = side * (now - liq) / now
  const pace = side * (recent[0] - now) / PACE_WINDOW_MIN // per minute, toward liquidation
  const gap = side * (now - liq)
  const minutes = pace > 0 ? gap / pace : null
  if ((minutes !== null && minutes <= WARN_MINUTES) || distance <= WARN_DISTANCE) {
    return { minutes: minutes === null ? null : Math.max(0, Math.round(minutes)), distance }
  }
  return null
}
