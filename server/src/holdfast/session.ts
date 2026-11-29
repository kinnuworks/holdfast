// Glue between the exchange and the plan: what's open now, what a cap would place, and
// placing it. Plans are kept server-side for two minutes so the tap arms exactly what the
// glasses showed.
import { createHash } from 'node:crypto'
import type { AlgoOrder, PositionRisk, UserTrade } from '../exchange/binance.js'
import { buildPlan, type Plan, type Position } from './plan.js'

export interface Exchange {
  positions(): Promise<PositionRisk[]>
  openAlgoOrders(symbol?: string): Promise<AlgoOrder[]>
  placeCloseStop(o: { symbol: string; positionSide: 1 | -1; trigger: number; clientAlgoId: string }): Promise<AlgoOrder>
  reduceMarket(o: { symbol: string; positionSide: 1 | -1; quantity: string; clientOrderId: string }): Promise<{ orderId: number; status: string; avgPrice: string; executedQty: string }>
  cancelAlgo(algoId: number): Promise<unknown>
  trades(symbol: string, startTime: number): Promise<UserTrade[]>
}

export type Recap = {
  since: number
  fills: { symbol: string; side: string; qty: number; price: number; realizedPnl: number; time: number }[]
  realized: number
  positions: Position[]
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
    // A position counts as protected only if resting stops on the closing side cover all of it:
    // one close-position stop, or reduce-only stops whose sizes add up to the position. Trailing
    // stops and take-profits don't count.
    const closing = side > 0 ? 'SELL' : 'BUY'
    const stops = algos.filter(a => a.symbol === r.symbol && a.algoStatus === 'NEW' && (a.orderType === 'STOP_MARKET' || a.orderType === 'STOP')
      && a.side === closing && Number(a.triggerPrice) > 0)
    const full = stops.filter(a => a.closePosition)
    const reduce = stops.filter(a => !a.closePosition && a.reduceOnly)
    const covered = full.length > 0 || reduce.reduce((n, a) => n + Number(a.quantity), 0) >= Math.abs(amt) - 1e-12
    const mark = Number(r.markPrice)
    // The furthest counted stop decides the worst case, so that's the loss held against the cap.
    const counted = covered ? (full.length ? full : reduce) : []
    const nearest = counted.map(a => Number(a.triggerPrice)).sort((a, b) => side * (a - b))[0]
    out.push({ symbol: r.symbol, side, qty: Math.abs(amt), mark, liq: Number(r.liquidationPrice) || 0, tickSize: f.tickSize, pnl: Number(r.unRealizedProfit) || 0,
      ...(nearest !== undefined ? { existingStop: nearest } : {}) })
  }
  return out
}

type Stored = { plan: Extract<Plan, { ok: true }>; positions: Position[]; expires: number }

export class Session {
  private plans = new Map<string, Stored>()
  constructor(private ex: Exchange, private filters: () => Promise<Filters>, private now = () => Date.now()) {}

  private cached: { at: number; positions: Promise<Position[]> } | null = null

  /** Positions and their stops, cached for two seconds so a busy client can't drain the exchange's request budget. */
  snapshot(fresh = false): Promise<Position[]> {
    if (!fresh && this.cached && this.now() - this.cached.at < 2000) return this.cached.positions
    const positions = Promise.all([this.ex.positions(), this.ex.openAlgoOrders(), this.filters()])
      .then(([risk, algos, filters]) => toPositions(risk, algos, filters))
    this.cached = { at: this.now(), positions }
    positions.catch(() => { this.cached = null })
    return positions
  }

  async propose(cap: number): Promise<{ planId: string | null; plan: Plan; positions: Position[] }> {
    for (const [id, p] of this.plans) if (this.now() > p.expires) this.plans.delete(id)
    const positions = await this.snapshot(true)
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

  /** What happened on the given symbols since a time: fills (stops that fired, closes) and what's still open. */
  async recap(since: number, symbols: string[]): Promise<Recap> {
    const fills: Recap['fills'] = []
    for (const sym of symbols) {
      for (const t of await this.ex.trades(sym, since)) {
        fills.push({ symbol: t.symbol, side: t.side, qty: Number(t.qty), price: Number(t.price), realizedPnl: Number(t.realizedPnl) - Number(t.commission), time: t.time })
      }
    }
    fills.sort((a, b) => a.time - b.time)
    const realized = Math.round(fills.reduce((a, f) => a + f.realizedPnl, 0) * 100) / 100
    return { since, fills, realized, positions: await this.snapshot() }
  }

  /** Public demo only: removes the stops Holdfast placed (client ids "hf-"), so the next visitor starts unprotected. */
  async resetDemo(olderThanMs = 3 * 60_000): Promise<number> {
    // Only stops older than a few minutes, so two visitors at once don't undo each other.
    const ours = (await this.ex.openAlgoOrders()).filter(a => a.clientAlgoId.startsWith('hf-') && this.now() - a.createTime > olderThanMs)
    // Each stop on its own: one failed cancel must not leave the rest of the demo stuck showing stops.
    let cancelled = 0
    for (const a of ours) {
      try { await this.ex.cancelAlgo(a.algoId); cancelled++ } catch (e) { console.error(`demo reset: cancel ${a.algoId}: ${(e as Error).message}`) }
    }
    if (ours.length) this.cached = null
    return cancelled
  }

  /** Places the plan's new stops. Same planId twice places nothing new (client ids are fixed). */
  /** Arms in flight, by plan: a second tap while the first is placing joins it instead of placing again. */
  private arming = new Map<string, Promise<{ placed: AlgoOrder[]; kept: string[]; cap: number; symbols: string[] }>>()

  arm(planId: string): Promise<{ placed: AlgoOrder[]; kept: string[]; cap: number; symbols: string[] }> {
    const inFlight = this.arming.get(planId)
    if (inFlight) return inFlight
    const run = this.armOnce(planId).finally(() => this.arming.delete(planId))
    this.arming.set(planId, run)
    return run
  }

  private async armOnce(planId: string): Promise<{ placed: AlgoOrder[]; kept: string[]; cap: number; symbols: string[] }> {
    const s = this.plans.get(planId)
    if (!s) throw new Error('That plan is gone. Ask for a new one.')
    if (this.now() > s.expires) { this.plans.delete(planId); throw new Error('That plan is more than two minutes old. Prices moved; ask for a new one.') }
    // The plan was sized for these positions; if one changed since the read-back, its stop would be wrong.
    const current = await this.snapshot(true)
    for (const p of s.positions) {
      const n = current.find(x => x.symbol === p.symbol)
      if (!n || n.side !== p.side || Math.abs(n.qty - p.qty) > 1e-12) {
        this.plans.delete(planId)
        throw new Error(`${p.symbol} changed since the read-back. Ask for a new plan.`)
      }
    }
    const resting = await this.ex.openAlgoOrders()
    const placed: AlgoOrder[] = []
    for (const l of s.plan.lines.filter(l => l.action === 'place')) {
      const clientAlgoId = `hf-${planId}-${l.symbol}`.slice(0, 36)
      const already = resting.find(a => a.clientAlgoId === clientAlgoId)
      placed.push(already ?? await this.ex.placeCloseStop({ symbol: l.symbol, positionSide: l.side, trigger: l.stop, clientAlgoId }))
    }
    this.plans.delete(planId)
    this.cached = null
    return { placed, kept: s.plan.lines.filter(l => l.action === 'keep').map(l => l.symbol), cap: s.plan.cap, symbols: s.plan.lines.map(l => l.symbol) }
  }
}
