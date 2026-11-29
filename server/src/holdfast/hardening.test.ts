import { describe, expect, it } from 'vitest'
import { buildApp } from '../app'
import type { AlgoOrder, PositionRisk } from '../exchange/binance'
import { Session, toPositions, type Exchange } from './session'

const eth: PositionRisk = { symbol: 'ETHUSDT', positionSide: 'BOTH', positionAmt: '2.000', entryPrice: '3700', markPrice: '3640', unRealizedProfit: '-120', liquidationPrice: '3412', notional: '7280', updateTime: 0 }
const filters = { ETHUSDT: { tickSize: 0.01, stepSize: 0.001 } }
const stop = (o: Partial<AlgoOrder>): AlgoOrder => ({ algoId: 1, clientAlgoId: 'x', algoType: 'CONDITIONAL', orderType: 'STOP_MARKET', symbol: 'ETHUSDT', side: 'SELL', positionSide: 'BOTH', quantity: '0', algoStatus: 'NEW', triggerPrice: '3500', workingType: 'MARK_PRICE', closePosition: false, priceProtect: true, reduceOnly: true, createTime: 0, updateTime: 0, ...o })

describe('what counts as protected', () => {
  it('a reduce-only stop for part of the position does not', () => {
    expect(toPositions([eth], [stop({ quantity: '1.000' })], filters)[0].existingStop).toBeUndefined()
  })
  it('reduce-only stops that add up to the position do, at the furthest trigger', () => {
    const p = toPositions([eth], [stop({ quantity: '1.000', triggerPrice: '3500' }), stop({ algoId: 2, quantity: '1.000', triggerPrice: '3450' })], filters)[0]
    expect(p.existingStop).toBe(3450)
  })
  it('a trailing stop does not', () => {
    expect(toPositions([eth], [stop({ orderType: 'TRAILING_STOP_MARKET', closePosition: true, reduceOnly: false })], filters)[0].existingStop).toBeUndefined()
  })
})

class ShrinkingExchange implements Exchange {
  qty = '2.000'
  async positions() { return [{ ...eth, positionAmt: this.qty }] }
  async openAlgoOrders() { return [] }
  async placeCloseStop(): Promise<AlgoOrder> { throw new Error('should not place') }
  async reduceMarket() { return { orderId: 1, status: 'FILLED', avgPrice: '1', executedQty: '1' } }
  async cancelAlgo() { return {} }
  async trades() { return [] }
}

describe('arming', () => {
  it('refuses when the position changed since the read-back', async () => {
    const ex = new ShrinkingExchange()
    const s = new Session(ex, async () => filters)
    const { planId } = await s.propose(300)
    ex.qty = '5.000'
    await expect(s.arm(planId!)).rejects.toThrow(/changed since the read-back/)
  })
})

describe('request checks', () => {
  const session = { snapshot: async () => [], propose: async () => ({ planId: null, plan: { ok: false, cap: 1, reason: 'x' }, positions: [] }) } as unknown as Session
  const app = buildApp({ session, token: 'a-long-enough-token', closes: async () => [] })
  const post = (path: string, body: unknown) => app.request(`/api/hf${path}`, { method: 'POST', headers: { Authorization: 'Bearer a-long-enough-token', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  it.each([[true], ['300'], [[5]], [-1], [1e300]])('rejects cap %j', async cap => {
    expect((await post('/plan', { cap })).status).toBe(422)
  })
  it('rejects a made-up plan id', async () => {
    expect((await post('/arm', { planId: '../../x' })).status).toBe(422)
  })
  it('refuses an oversized body', async () => {
    expect((await post('/plan', { transcript: 'x'.repeat(20_000) })).status).toBe(413)
  })
})

describe('bug check 3 (Field watch, a2c4e6d): the rate limit can\'t be dodged with a forged header', () => {
  // Railway's proxy replaces both X-Real-IP and X-Forwarded-For with the connection's address (checked live
  // 2026-11-29: forged values never reached the server; X-Forwarded-For arrives as [client, edge hop], and the
  // edge hop changes per request). So the limit keys on X-Real-IP, then the first X-Forwarded-For value.
  it('counts by the address the proxy saw (X-Real-IP), not a forwarded-for value the caller wrote', async () => {
    const session = { snapshot: async () => [] } as unknown as Session
    const app = buildApp({ session, token: 'a-long-enough-token', closes: async () => [] })
    let limited = 0
    for (let i = 0; i < 130; i++) {
      const r = await app.request('/api/hf/config', { headers: { Authorization: 'Bearer a-long-enough-token', 'X-Real-IP': '203.0.113.7', 'X-Forwarded-For': `10.0.0.${i}, 152.233.0.${i}` } })
      if (r.status === 429) limited++
    }
    expect(limited).toBeGreaterThan(0)
  })
})
