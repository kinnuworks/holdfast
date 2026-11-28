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

describe('exchange clock', () => {
  const real = globalThis.fetch
  const stamp = (url: string) => Number(new URL(url).searchParams.get('timestamp'))
  it("signs with Binance's clock after a -1021 and sends the rejected request once more", async () => {
    const urls: string[] = []
    const server = Date.now() - 4000 // our clock runs 4 s ahead of the exchange
    globalThis.fetch = (async (u: string) => {
      urls.push(String(u))
      if (String(u).includes('/fapi/v1/time')) return new Response(JSON.stringify({ serverTime: server }), { status: 200 })
      if (urls.filter(x => x.includes('/fapi/v1/algoOrder')).length === 1) {
        return new Response(JSON.stringify({ code: -1021, msg: "Timestamp for this request was 1000ms ahead of the server's time." }), { status: 400 })
      }
      return new Response('{"algoId":1}', { status: 200 })
    }) as typeof fetch
    const b = new BinanceFutures({ key: 'k', secret: 's' })
    // An order rejected for its timestamp never reached the book, so sending it again is safe.
    expect(await b.signed('POST', '/fapi/v1/algoOrder', { symbol: 'ETHUSDT' })).toEqual({ algoId: 1 })
    const signed = urls.filter(x => x.includes('/fapi/v1/algoOrder'))
    expect(signed).toHaveLength(2)
    expect(Math.abs(stamp(signed[1]) - server)).toBeLessThan(1500)
    globalThis.fetch = real
  })
  it('keeps using the measured offset after a sync', async () => {
    const urls: string[] = []
    const server = Date.now() + 3000
    globalThis.fetch = (async (u: string) => {
      urls.push(String(u))
      return new Response(String(u).includes('/fapi/v1/time') ? JSON.stringify({ serverTime: server }) : '[]', { status: 200 })
    }) as typeof fetch
    const b = new BinanceFutures({ key: 'k', secret: 's' })
    await b.syncTime()
    await b.signed('GET', '/fapi/v3/positionRisk')
    expect(Math.abs(stamp(urls[1]) - server)).toBeLessThan(1500)
    globalThis.fetch = real
  })
})
