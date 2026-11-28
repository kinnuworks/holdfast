// Turns one loss cap into protective stops across open positions. Pure: no I/O.
// Every number comes from the user's cap and the exchange's own prices and filters;
// nothing here picks a market view.

export type Side = 1 | -1 // 1 long, -1 short

export type Position = {
  symbol: string
  side: Side
  qty: number        // absolute size in base units
  mark: number
  liq: number        // exchange's liquidation price (0 if none)
  tickSize: number
  existingStop?: number // trigger price of a resting stop that closes this position
  pnl?: number          // the exchange's unrealized profit and loss, in USDT
}

export type StopLine = {
  symbol: string
  side: Side
  action: 'place' | 'keep'
  stop: number
  lossAtStop: number // loss from the current mark if the stop fills at its trigger
  /** The cap allowed a wider stop, but liquidation would come first, so the stop sits just inside it. */
  nearLiquidation?: boolean
}

export type Plan =
  | { ok: true; cap: number; lines: StopLine[]; totalLoss: number }
  | { ok: false; cap: number; reason: string }

// A stop closer than this to the mark would fire on noise; one past this distance from
// liquidation could be beaten by the liquidation engine.
export const MIN_STOP_DISTANCE = 0.002 // 0.2% of mark
export const LIQ_BUFFER = 0.003        // stay 0.3% of mark inside liquidation

const lossAt = (p: Position, stop: number) => Math.max(0, p.side * (p.mark - stop) * p.qty)

// Round toward the mark so rounding never adds loss.
function roundTowardMark(p: Position, price: number) {
  const ticks = price / p.tickSize
  const r = p.side > 0 ? Math.ceil(ticks - 1e-9) : Math.floor(ticks + 1e-9)
  return Number((r * p.tickSize).toFixed(10))
}

export function buildPlan(positions: Position[], cap: number): Plan {
  if (!(cap > 0) || !Number.isFinite(cap)) return { ok: false, cap, reason: 'The loss cap must be a positive amount.' }
  positions = positions.filter(p => p.qty > 0 && p.mark > 0)
  if (positions.length === 0) return { ok: false, cap, reason: 'No open positions to protect.' }

  const lines: StopLine[] = []
  let remaining = cap
  const open: Position[] = []
  for (const p of positions) {
    if (p.existingStop !== undefined) {
      const loss = lossAt(p, p.existingStop)
      lines.push({ symbol: p.symbol, side: p.side, action: 'keep', stop: p.existingStop, lossAtStop: round2(loss) })
      remaining -= loss
    } else open.push(p)
  }
  if (remaining < 0 || (remaining <= 0 && open.length > 0)) {
    return { ok: false, cap, reason: `Your existing stops already risk $${round2(cap - remaining)}, more than the $${cap} cap.` }
  }
  if (open.length === 0) return { ok: false, cap, reason: `Every position already has a stop; together they risk $${round2(cap - remaining)}.` }

  // Share what is left in proportion to each unprotected position's notional.
  const totalNotional = open.reduce((a, p) => a + p.qty * p.mark, 0)
  for (const p of open) {
    const share = remaining * (p.qty * p.mark) / totalNotional
    let stop = p.mark - p.side * share / p.qty
    let nearLiquidation = false
    if (p.liq > 0) {
      const inside = p.liq + p.side * LIQ_BUFFER * p.mark
      if (p.side * (stop - inside) < 0) { stop = inside; nearLiquidation = true } // never let liquidation come first
    }
    stop = roundTowardMark(p, stop)
    if (!(stop >= p.tickSize)) return { ok: false, cap, reason: `$${cap} would put the ${p.symbol} stop at or below zero. Try a smaller cap.` }
    if (p.side * (p.mark - stop) < MIN_STOP_DISTANCE * p.mark) {
      return { ok: false, cap, reason: `$${cap} is too tight for ${p.symbol}: its stop would sit within 0.2% of the price.` }
    }
    lines.push({ symbol: p.symbol, side: p.side, action: 'place', stop, lossAtStop: round2(lossAt(p, stop)), ...(nearLiquidation ? { nearLiquidation } : {}) })
  }
  const totalLoss = round2(lines.reduce((a, l) => a + l.lossAtStop, 0))
  // A last guard: whatever the rounding, a plan that could lose more than the cap is never offered.
  if (totalLoss > cap) return { ok: false, cap, reason: `These stops would risk $${totalLoss}, more than the $${cap} cap. Try a slightly larger cap.` }
  return { ok: true, cap, lines, totalLoss }
}

const round2 = (n: number) => Math.round(n * 100) / 100
