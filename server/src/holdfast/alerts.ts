// Spoken price alerts: "tell me if ETH drops below sixteen hundred". Kept on the server, checked
// against the exchange's mark price, fired once, so they work while the glasses app is closed too
// (through Telegram when it's set up).
import { parseAmount } from './parse.js'

export type PriceAlert = { id: string; symbol: string; direction: 'below' | 'above'; price: number; createdAt: number }
export type FiredAlert = PriceAlert & { mark: number }

const NAMES: Record<string, string> = {
  btc: 'BTCUSDT', bitcoin: 'BTCUSDT', eth: 'ETHUSDT', ether: 'ETHUSDT', ethereum: 'ETHUSDT', sol: 'SOLUSDT', solana: 'SOLUSDT',
  bnb: 'BNBUSDT', xrp: 'XRPUSDT', ripple: 'XRPUSDT', doge: 'DOGEUSDT', dogecoin: 'DOGEUSDT',
}
const BELOW = /\b(below|under|drops?\s+(?:below|under|to)|falls?\s+(?:below|under|to)|loses|dips?\s+(?:below|under|to)|breaks?\s+down\s+(?:through|below))\b/
const ABOVE = /\b(above|over|rises?\s+(?:above|over|to)|goes\s+(?:above|over)|breaks?\s+(?:above|through|out\s+above)|hits)\b/

/** "alert me if eth drops below 1,600" -> { symbol: 'ETHUSDT', direction: 'below', price: 1600 }, or null if it isn't an alert. */
export function parseAlert(transcript: string, known: (symbol: string) => boolean = () => false):
  { symbol: string; direction: 'below' | 'above'; price: number } | { error: string } | null {
  const t = transcript.toLowerCase().replace(/[!?]|\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim()
  if (!/\b(alert|tell|warn|ping|let me know|notify)\b/.test(t)) return null
  // Coin names we know first; otherwise any word that is a symbol the exchange lists.
  const words = t.split(/[\s,]+/)
  const named = words.find(w => NAMES[w])
  const listed = named ? undefined : words.find(w => /^[a-z]{2,10}$/.test(w) && known(`${w.toUpperCase()}USDT`))
  const symbol = named ? NAMES[named] : listed ? `${listed.toUpperCase()}USDT` : null
  const dir = BELOW.test(t) ? 'below' : ABOVE.test(t) ? 'above' : null
  const m = t.match(/(?:below|under|above|over|to|through|loses|hits)\s+(.+)$/)
  const AMOUNT_WORD = /^(\d[\d,.]*k?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|and|a|dollars?|bucks|usd|usdt|\$[\d,.]+k?)$/
  const rest = m ? m[1].replace(/[$,]/g, s => (s === '$' ? ' ' : '')).trim().split(/[\s-]+/).filter(Boolean) : []
  const clean = rest.length > 0 && rest.every(w => AMOUNT_WORD.test(w))
  const price = m && clean ? parseAmount(m[1]) : null
  if (!symbol) return { error: `Didn't catch which coin in "${transcript.trim()}". Try "tell me if ETH drops below sixteen hundred".` }
  if (!dir || price === null || !(price > 0)) return { error: `Didn't catch the price in "${transcript.trim()}". Try "tell me if ETH drops below sixteen hundred".` }
  return { symbol, direction: dir, price }
}

export class Alerts {
  private list: PriceAlert[] = []
  private seq = 0
  constructor(private now = () => Date.now()) {}

  add(a: { symbol: string; direction: 'below' | 'above'; price: number }): PriceAlert {
    const alert = { ...a, id: `al${++this.seq}`, createdAt: this.now() }
    this.list = [...this.list.filter(x => !(x.symbol === a.symbol && x.direction === a.direction)), alert].slice(-20)
    return alert
  }

  all() { return [...this.list] }

  private fired: (FiredAlert & { firedAt: number })[] = []

  symbols() { return [...new Set(this.list.map(a => a.symbol))] }

  /** Alerts whose price the mark has crossed; each fires once and is removed. */
  check(marks: Record<string, number>): FiredAlert[] {
    const fired: FiredAlert[] = []
    this.list = this.list.filter(a => {
      const mark = marks[a.symbol]
      if (mark === undefined) return true
      const hit = a.direction === 'below' ? mark <= a.price : mark >= a.price
      if (hit) fired.push({ ...a, mark })
      return !hit
    })
    this.fired = [...this.fired.filter(f => this.now() - f.firedAt < 10 * 60_000), ...fired.map(f => ({ ...f, firedAt: this.now() }))]
    return fired
  }

  /** Alerts that fired in the last ten minutes, for a surface that wasn't the one that checked. */
  recent(): FiredAlert[] { return this.fired.filter(f => this.now() - f.firedAt < 10 * 60_000).map(({ firedAt: _f, ...rest }) => rest) }
}
