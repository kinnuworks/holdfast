import { describe, expect, it } from 'vitest'
import type { AlgoOrder, PositionRisk } from '../exchange/binance'
import { halfQty, Session, toPositions, type Exchange } from './session'

const risk: PositionRisk[] = [
  { symbol: 'ETHUSDT', positionSide: 'BOTH', positionAmt: '2.000', entryPrice: '3700', markPrice: '3640', unRealizedProfit: '-120', liquidationPrice: '3412', notional: '7280', updateTime: 0 },
  { symbol: 'BTCUSDT', positionSide: 'BOTH', positionAmt: '0.100', entryPrice: '90000', markPrice: '92220', unRealizedProfit: '222', liquidationPrice: '83500', notional: '9222', updateTime: 0 },
  { symbol: 'SOLUSDT', positionSide: 'BOTH', positionAmt: '0', entryPrice: '0', markPrice: '180', unRealizedProfit: '0', liquidationPrice: '0', notional: '0', updateTime: 0 },
]
const stop = (o: Partial<AlgoOrder>): AlgoOrder => ({ algoId: 1, clientAlgoId: 'x', algoType: 'CONDITIONAL', orderType: 'STOP_MARKET', symbol: 'BTCUSDT', side: 'SELL', positionSide: 'BOTH', quantity: '0', algoStatus: 'NEW', triggerPrice: '91200', workingType: 'MARK_PRICE', closePosition: true, priceProtect: true, reduceOnly: false, createTime: 0, updateTime: 0, ...o })
const filters = { ETHUSDT: { tickSize: 0.01, stepSize: 0.001 }, BTCUSDT: { tickSize: 0.1, stepSize: 0.001 }, SOLUSDT: { tickSize: 0.01, stepSize: 0.01 } }

class TestExchange implements Exchange {
  algos: AlgoOrder[] = [stop({})]
  placedCount = 0
  async positions() { return risk }
  async openAlgoOrders() { return this.algos }
  async placeCloseStop(o: { symbol: string; positionSide: 1 | -1; trigger: number; clientAlgoId: string }) {
    this.placedCount++
    const a = stop({ algoId: 100 + this.placedCount, clientAlgoId: o.clientAlgoId, symbol: o.symbol, side: o.positionSide > 0 ? 'SELL' : 'BUY', triggerPrice: String(o.trigger) })
    this.algos.push(a)
    return a
  }
  async trades(symbol: string) { return symbol === 'ETHUSDT' ? [{ symbol, id: 1, orderId: 9, side: 'SELL', price: '3541', qty: '2', realizedPnl: '-198', commission: '1.42', time: 2000 }] : [] }
  async cancelAlgo(algoId: number) { this.algos = this.algos.filter(a => a.algoId !== algoId); return {} }
  async reduceMarket(o: { symbol: string; positionSide: 1 | -1; quantity: string; clientOrderId: string }) {
    return { orderId: 7, status: 'FILLED', avgPrice: '3600', executedQty: o.quantity }
  }
}

describe('positions from the exchange', () => {
  it('skips flat symbols and finds the resting stop', () => {
    const ps = toPositions(risk, [stop({})], filters)
    expect(ps.map(p => p.symbol)).toEqual(['ETHUSDT', 'BTCUSDT'])
    expect(ps.find(p => p.symbol === 'BTCUSDT')!.existingStop).toBe(91200)
    expect(ps.find(p => p.symbol === 'ETHUSDT')!.existingStop).toBeUndefined()
  })
  it('ignores take-profits and wrong-side stops', () => {
    const ps = toPositions(risk, [stop({ orderType: 'TAKE_PROFIT_MARKET' }), stop({ side: 'BUY' })], filters)
    expect(ps.find(p => p.symbol === 'BTCUSDT')!.existingStop).toBeUndefined()
  })
})

describe('session', () => {
  it('arms only the new stops, once', async () => {
    const ex = new TestExchange()
    const s = new Session(ex, async () => filters)
    const { planId, plan } = await s.propose(300)
    expect(plan.ok).toBe(true)
    const r = await s.arm(planId!)
    expect(r.placed.map(p => p.symbol)).toEqual(['ETHUSDT'])
    expect(r.kept).toEqual(['BTCUSDT'])
    await expect(s.arm(planId!)).rejects.toThrow(/gone/)
    expect(ex.placedCount).toBe(1)
  })
  it('refuses a stale plan', async () => {
    let t = 0
    const s = new Session(new TestExchange(), async () => filters, () => t)
    const { planId } = await s.propose(300)
    t = 121_000
    await expect(s.arm(planId!)).rejects.toThrow(/two minutes/)
  })
})

describe('close half', () => {
  it('rounds half down to the lot step', () => {
    expect(halfQty(2, 0.001)).toBe('1.000')
    expect(halfQty(0.105, 0.001)).toBe('0.052')
    expect(halfQty(3, 1)).toBe('1')
  })
  it('sends a reduce-only half of the position', async () => {
    const s = new Session(new TestExchange(), async () => filters)
    const r = await s.closeHalf('ETHUSDT')
    expect(r.executedQty).toBe('1.000')
  })
})

describe('demo reset', () => {
  it('removes only the stops Holdfast placed', async () => {
    const ex = new TestExchange()
    const s = new Session(ex, async () => filters)
    const { planId } = await s.propose(300)
    await s.arm(planId!)
    expect(await s.resetDemo()).toBe(1)
    expect(ex.algos.map(a => a.clientAlgoId)).toEqual(['x'])
  })
  it('keeps cancelling the other stops when one cancel fails', async () => {
    const ex = new TestExchange()
    const s = new Session(ex, async () => filters)
    ex.algos.push({ ...ex.algos[0], algoId: 901, clientAlgoId: 'hf-old-ETHUSDT', createTime: 0 } as never,
      { ...ex.algos[0], algoId: 902, clientAlgoId: 'hf-old-BTCUSDT', createTime: 0 } as never)
    const cancel = ex.cancelAlgo.bind(ex)
    ex.cancelAlgo = async (id: number) => { if (id === 901) throw new Error('Binance: -1021'); return cancel(id) }
    expect(await s.resetDemo()).toBe(1)
    expect(ex.algos.map(a => a.algoId)).toContain(901)
    expect(ex.algos.map(a => a.algoId)).not.toContain(902)
  })
})

describe('recap', () => {
  it('sums what the stops cost and lists what is still open', async () => {
    const r = await new Session(new TestExchange(), async () => filters).recap(1000, ['ETHUSDT', 'BTCUSDT'])
    expect(r.fills).toHaveLength(1)
    expect(r.realized).toBeCloseTo(-199.42, 2)
    expect(r.positions.map(p => p.symbol)).toEqual(['ETHUSDT', 'BTCUSDT'])
  })
})

describe('final bug check (Field watch, 2b96b0a): arming the same plan twice at once', () => {
  it('places each stop once, and both calls get the same result', async () => {
    // Like Binance: each read is a fresh copy, and placing an order takes a moment.
    class SlowExchange extends TestExchange {
      async openAlgoOrders() { return [...this.algos] }
      async placeCloseStop(o: { symbol: string; positionSide: 1 | -1; trigger: number; clientAlgoId: string }) {
        await new Promise(r => setTimeout(r, 20))
        return super.placeCloseStop(o)
      }
    }
    const ex = new SlowExchange()
    const s = new Session(ex, async () => filters)
    const { planId } = await s.propose(300)
    const [a, b] = await Promise.all([s.arm(planId!), s.arm(planId!)])
    expect(ex.placedCount).toBe(1)
    expect(a.placed.map(p => p.algoId)).toEqual(b.placed.map(p => p.algoId))
  })
})
