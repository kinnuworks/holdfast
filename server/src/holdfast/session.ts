// Glue between the exchange and the plan: what's open now, what a cap would place, and
// placing it. Plans are kept server-side for two minutes so the tap arms exactly what the
// glasses showed.
import { createHash } from 'node:crypto'
import type { AlgoOrder, PositionRisk } from '../exchange/binance.js'
import { buildPlan, type Plan, type Position } from './plan.js'

export interface Exchange {
  positions(): Promise<PositionRisk[]>
  openAlgoOrders(symbol?: string): Promise<AlgoOrder[]>
  placeCloseStop(o: { symbol: string; positionSide: 1 | -1; trigger: number; clientAlgoId: string }): Promise<AlgoOrder>
  reduceMarket(o: { symbol: string; positionSide: 1 | -1; quantity: string; clientOrderId: string }): Promise<{ orderId: number; status: string; avgPrice: string; executedQty: string }>
  cancelAlgo(algoId: number): Promise<unknown>
}

/** Half the position, rounded down to the lot step (never more than half). */
export function halfQty(qty: number, step: number): string {
  const decimals = Math.max(0, Math.round(-Math.log10(step)))
  const steps = Math.floor((qty / 2) / step + 1e-9)
  return (steps * step).toFixed(decimals)
}

export type Filters = Record<string, { tickSize: number; stepSize: number }>

export function toPositions(risk: PositionRisk[], algos: AlgoOrder[], filters: Filters): Position[] {
  const out: Position[] = []
  for (const r of risk) {
    const amt = Number(r.positionAmt)
    if (!amt) continue
    const side: 1 | -1 = amt > 0 ? 1 : -1
    const f = filters[r.symbol]
    if (!f) throw new Error(`no exchange filters for ${r.symbol}`)
    // A resting stop protects this position if it closes it (closePosition or reduceOnly) on the right side.
    const stops = algos.filter(a => a.symbol === r.symbol && a.algoStatus === 'NEW' && /STOP/.test(a.orderType) && !/TAKE_PROFIT/.test(a.orderType)
      && (a.closePosition || a.reduceOnly) && a.side === (side > 0 ? 'SELL' : 'BUY'))
    // The nearest protective stop to the mark is the one that would fire first.
    const mark = Number(r.markPrice)
    const nearest = stops.map(s => Number(s.triggerPrice)).sort((a, b) => side * (b - a))[0]
    out.push({ symbol: r.symbol, side, qty: Math.abs(amt), mark, liq: Number(r.liquidationPrice) || 0, tickSize: f.tickSize,
      ...(nearest !== undefined ? { existingStop: nearest } : {}) })
  }
  return out
}

type Stored = { plan: Extract<Plan, { ok: true }>; positions: Position[]; expires: number }

export class Session {
  private plans = new Map<string, Stored>()
  constructor(private ex: Exchange, private filters: () => Promise<Filters>, private now = () => Date.now()) {}

  async snapshot(): Promise<Position[]> {
    const [risk, algos, filters] = await Promise.all([this.ex.positions(), this.ex.openAlgoOrders(), this.filters()])
    return toPositions(risk, algos, filters)
  }

  async propose(cap: number): Promise<{ planId: string | null; plan: Plan; positions: Position[] }> {
    const positions = await this.snapshot()
    const plan = buildPlan(positions, cap)
    if (!plan.ok) return { planId: null, plan, positions }
    const planId = createHash('sha256').update(JSON.stringify(plan.lines) + this.now()).digest('hex').slice(0, 12)
    this.plans.set(planId, { plan, positions, expires: this.now() + 120_000 })
    return { planId, plan, positions }
  }

  /** Closes half of one position with a reduce-only market order (the warning card's one action). */
  async closeHalf(symbol: string) {
    const [positions, filters] = await Promise.all([this.snapshot(), this.filters()])
    const p = positions.find(x => x.symbol === symbol)
    if (!p) throw new Error(`No open ${symbol} position.`)
    const qty = halfQty(p.qty, filters[symbol].stepSize)
    if (Number(qty) <= 0) throw new Error(`${symbol} is too small to halve.`)
    return this.ex.reduceMarket({ symbol, positionSide: p.side, quantity: qty, clientOrderId: `hf-half-${symbol}-${this.now()}`.slice(0, 36) })
  }

  /** Public demo only: removes the stops Holdfast placed (client ids "hf-"), so the next visitor starts unprotected. */
  async resetDemo(): Promise<number> {
    const ours = (await this.ex.openAlgoOrders()).filter(a => a.clientAlgoId.startsWith('hf-'))
    for (const a of ours) await this.ex.cancelAlgo(a.algoId)
    return ours.length
  }

  /** Places the plan's new stops. Same planId twice places nothing new (client ids are fixed). */
  async arm(planId: string): Promise<{ placed: AlgoOrder[]; kept: string[] }> {
    const s = this.plans.get(planId)
    if (!s) throw new Error('That plan is gone. Ask for a new one.')
    if (this.now() > s.expires) { this.plans.delete(planId); throw new Error('That plan is more than two minutes old. Prices moved; ask for a new one.') }
    const resting = await this.ex.openAlgoOrders()
    const placed: AlgoOrder[] = []
    for (const l of s.plan.lines.filter(l => l.action === 'place')) {
      const clientAlgoId = `hf-${planId}-${l.symbol}`.slice(0, 36)
      const already = resting.find(a => a.clientAlgoId === clientAlgoId)
      placed.push(already ?? await this.ex.placeCloseStop({ symbol: l.symbol, positionSide: l.side, trigger: l.stop, clientAlgoId }))
    }
    this.plans.delete(planId)
    return { placed, kept: s.plan.lines.filter(l => l.action === 'keep').map(l => l.symbol) }
  }
}
