import { describe, expect, it } from 'vitest'
import { BinanceFutures, sign } from './binance'

describe('binance signing', () => {
  it("matches Binance's documented HMAC example", () => {
    const secret = 'NhqPtmdSJYdKjVHjA7PZj4Mge3R5YNiP1e3UZjInClVN65XAbvqqM6A7H5fATj0j'
    const q = 'symbol=LTCBTC&side=BUY&type=LIMIT&timeInForce=GTC&quantity=1&price=0.1&recvWindow=5000&timestamp=1499827319559'
    expect(sign(q, secret)).toBe('c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71')
  })
  it('refuses to start without a key', () => {
    expect(() => new BinanceFutures({ key: '', secret: '' })).toThrow(/required/)
  })
})

describe('retries', () => {
  const real = globalThis.fetch
  it('retries a read once after a dropped connection, never an order', async () => {
    let calls = 0
    globalThis.fetch = (async () => { calls++; if (calls === 1) throw new TypeError('fetch failed'); return new Response('[]', { status: 200 }) }) as typeof fetch
    const b = new BinanceFutures({ key: 'k', secret: 's' })
    expect(await b.signed('GET', '/fapi/v3/positionRisk')).toEqual([])
    expect(calls).toBe(2)
    calls = 0
    await expect(b.signed('POST', '/fapi/v1/algoOrder')).rejects.toThrow(/fetch failed/)
    expect(calls).toBe(1)
    globalThis.fetch = real
  })
})
