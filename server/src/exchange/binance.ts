// Binance USDⓈ-M futures client for the demo account (https://demo-fapi.binance.com).
// Signed requests run only on the server; the key never reaches the glasses app.
import { createHmac } from 'node:crypto'

export const DEMO_BASE = 'https://demo-fapi.binance.com'

export function sign(query: string, secret: string): string {
  return createHmac('sha256', secret).update(query).digest('hex')
}

export type BinanceConfig = { key: string; secret: string; base?: string; recvWindow?: number }

export class BinanceError extends Error {
  constructor(public status: number, public code: number | undefined, msg: string) { super(msg) }
}

export class BinanceFutures {
  private base: string
  constructor(private cfg: BinanceConfig) {
    if (!cfg.key || !cfg.secret) throw new Error('Binance demo key and secret are required (BINANCE_FUTURES_TESTNET_API_KEY / _SECRET)')
    this.base = cfg.base ?? DEMO_BASE
  }

  static fromEnv(env = process.env) {
    return new BinanceFutures({ key: env.BINANCE_FUTURES_TESTNET_API_KEY ?? '', secret: env.BINANCE_FUTURES_TESTNET_SECRET ?? '', base: env.BINANCE_FUTURES_BASE })
  }

  /** Milliseconds to add to our clock to get Binance's (measured by syncTime). */
  private offset = 0

  /** Measures our clock against Binance's: a host whose clock runs fast gets every signed request refused (-1021). */
  async syncTime(): Promise<number> {
    const t0 = Date.now()
    const res = await fetch(`${this.base}/fapi/v1/time`)
    const t1 = Date.now()
    const { serverTime } = await res.json() as { serverTime: number }
    if (!Number.isFinite(serverTime)) throw new Error('Binance /fapi/v1/time: no serverTime')
    this.offset = serverTime - Math.round((t0 + t1) / 2)
    return this.offset
  }

  /**
   * Reads get one retry after a dropped connection; orders and cancels never do (sending one twice is worse than
   * failing loudly). The one exception is -1021: Binance refused the request for its timestamp before acting on it,
   * so after resyncing the clock it is sent once more, orders included.
   */
  async signed<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
    try {
      return await this.signedOnce<T>(method, path, params)
    } catch (e) {
      if (e instanceof BinanceError && e.code === -1021) {
        await this.syncTime()
        return this.signedOnce<T>(method, path, params)
      }
      if (method !== 'GET' || e instanceof BinanceError) throw e
      await new Promise(r => setTimeout(r, 400))
      return this.signedOnce<T>(method, path, params)
    }
  }

  private async signedOnce<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v))
    q.set('recvWindow', String(this.cfg.recvWindow ?? 5000))
    q.set('timestamp', String(Date.now() + this.offset - 250)) // a little behind Binance's clock, never ahead of it
    const query = q.toString()
    const url = `${this.base}${path}?${query}&signature=${sign(query, this.cfg.secret)}`
    const res = await fetch(url, { method, headers: { 'X-MBX-APIKEY': this.cfg.key } })
    const text = await res.text()
    let body: unknown
    try { body = JSON.parse(text) } catch { throw new BinanceError(res.status, undefined, `Binance ${path}: ${res.status} ${text.slice(0, 200)}`) }
    if (!res.ok) {
      const b = body as { code?: number; msg?: string }
      throw new BinanceError(res.status, b.code, `Binance ${path}: ${b.code} ${b.msg}`)
    }
    return body as T
  }

  positions() { return this.signed<PositionRisk[]>('GET', '/fapi/v3/positionRisk') }
  openAlgoOrders(symbol?: string) { return this.signed<AlgoOrder[]>('GET', '/fapi/v1/openAlgoOrders', { symbol }) }
  algoOrder(algoId: number) { return this.signed<AlgoOrder>('GET', '/fapi/v1/algoOrder', { algoId }) }
  cancelAlgo(algoId: number) { return this.signed<unknown>('DELETE', '/fapi/v1/algoOrder', { algoId }) }

  /** Fills on one symbol since a time (ms). */
  trades(symbol: string, startTime: number) {
    return this.signed<UserTrade[]>('GET', '/fapi/v1/userTrades', { symbol, startTime })
  }

  /** A stop that closes the whole position when the mark price reaches the trigger. */
  placeCloseStop(o: { symbol: string; positionSide: 1 | -1; trigger: number; clientAlgoId: string }) {
    return this.signed<AlgoOrder>('POST', '/fapi/v1/algoOrder', {
      algoType: 'CONDITIONAL', symbol: o.symbol, side: o.positionSide > 0 ? 'SELL' : 'BUY', type: 'STOP_MARKET',
      triggerPrice: o.trigger, closePosition: 'true', workingType: 'MARK_PRICE', priceProtect: 'true',
      clientAlgoId: o.clientAlgoId, newOrderRespType: 'RESULT',
    })
  }

  /** Reduce-only market order (close half from the in-meeting warning). */
  reduceMarket(o: { symbol: string; positionSide: 1 | -1; quantity: string; clientOrderId: string }) {
    return this.signed<{ orderId: number; status: string; avgPrice: string; executedQty: string }>('POST', '/fapi/v1/order', {
      symbol: o.symbol, side: o.positionSide > 0 ? 'SELL' : 'BUY', type: 'MARKET', quantity: o.quantity,
      reduceOnly: 'true', newClientOrderId: o.clientOrderId, newOrderRespType: 'RESULT',
    })
  }
}

export type PositionRisk = {
  symbol: string; positionSide: string; positionAmt: string; entryPrice: string; markPrice: string
  unRealizedProfit: string; liquidationPrice: string; notional: string; isolatedMargin?: string; updateTime: number
}

export type UserTrade = { symbol: string; id: number; orderId: number; side: string; price: string; qty: string; realizedPnl: string; commission: string; time: number }

export type AlgoOrder = {
  algoId: number; clientAlgoId: string; algoType: string; orderType: string; symbol: string; side: string
  positionSide: string; quantity: string; algoStatus: string; triggerPrice: string; workingType: string
  closePosition: boolean; priceProtect: boolean; reduceOnly: boolean; createTime: number; updateTime: number
  actualOrderId?: string; actualPrice?: string; actualQty?: string
}

// Public market data (no key).
export async function publicGet<T>(path: string, base = DEMO_BASE): Promise<T> {
  const res = await fetch(`${base}${path}`)
  if (!res.ok) throw new Error(`Binance public ${path}: ${res.status}`)
  return res.json() as Promise<T>
}
