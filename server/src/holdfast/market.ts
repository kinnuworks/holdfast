// Public market data the plan and the warning need (no key).
import { publicGet } from '../exchange/binance.js'
import type { Filters } from './session.js'

type ExchangeInfo = { symbols: { symbol: string; filters: { filterType: string; tickSize?: string; stepSize?: string }[] }[] }

let cached: { at: number; filters: Filters } | null = null

export async function loadFilters(base?: string): Promise<Filters> {
  if (cached && Date.now() - cached.at < 3600_000) return cached.filters
  const info = await publicGet<ExchangeInfo>('/fapi/v1/exchangeInfo', base)
  const filters: Filters = {}
  for (const s of info.symbols) {
    const price = s.filters.find(f => f.filterType === 'PRICE_FILTER')
    const lot = s.filters.find(f => f.filterType === 'LOT_SIZE')
    if (price?.tickSize && lot?.stepSize) filters[s.symbol] = { tickSize: Number(price.tickSize), stepSize: Number(lot.stepSize) }
  }
  cached = { at: Date.now(), filters }
  return filters
}

/** The last closed 1-minute mark-price closes, oldest first. */
export async function closedMarkCloses(symbol: string, n = 6, base?: string): Promise<number[]> {
  const rows = await publicGet<[number, string, string, string, string, string, number][]>(`/fapi/v1/markPriceKlines?symbol=${encodeURIComponent(symbol)}&interval=1m&limit=${n + 1}`, base)
  const now = Date.now()
  return rows.filter(r => r[6] < now).slice(-n).map(r => Number(r[4]))
}
