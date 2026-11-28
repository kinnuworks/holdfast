// Every screen Holdfast shows: a head, a body and a foot, with hairlines and frames for emphasis. Pure: state in, screen out.
import type { FiredAlert, Meeting, Placed, Plan, Position, PriceAlert, Recap, Warning } from './api'
import type { Box, Screen } from './screen'

export type View =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'idle'; meeting: Meeting | null; positions: Position[]; now: Date; lastCap: number | null }
  | { kind: 'listening' }
  | { kind: 'thinking'; heard?: string }
  | { kind: 'readback'; plan: Extract<Plan, { ok: true }>; heard?: string }
  | { kind: 'rejected'; reason: string }
  | { kind: 'armed'; placed: Placed[]; kept: string[]; until: Date | null }
  | { kind: 'warning'; warning: Warning }
  | { kind: 'closed'; symbol: string; qty: string; avgPrice: string; orderId: number }
  | { kind: 'recap'; from: Date; to: Date; recap: Recap; cap: number | null }
  | { kind: 'alertSet'; alert: PriceAlert; mark: number | null }
  | { kind: 'alertFired'; alert: FiredAlert; holding: boolean }

const sym = (s: string) => s.replace(/USDT$/, '')
const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
const price = (n: number) => (n >= 10 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : n.toPrecision(4))
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` // the wearer's local time

/** How a card frames its parts. The display has no fills, so a border is the only emphasis besides brightness. */
type Look = {
  /** The body is a receipt: framed, like a ticket stub (order IDs on the exchange). */
  ticket?: boolean
  /** The one card that may interrupt a meeting: the whole display is framed. */
  alert?: boolean
}

// The display is 576 x 288. Text sits 12 px in from the edges; the head is the one thing that
// matters, a hairline separates it from the detail, and the foot is framed only when it names a
// gesture, so a framed line always means "you can do this now".
const IN = 8, W = 576 - 2 * IN

function card(head: string, body: string, foot: string, look: Look = {}): Screen {
  const action = /^(Tap|Hold|Release)/.test(foot)
  const boxes: Box[] = [
    { id: 1, name: 'head', x: IN, y: 4, w: W, h: 40, text: head, capture: true, pad: 4 },
    { id: 2, name: 'body', x: IN, y: 56, w: W, h: look.ticket ? 158 : 168, text: body, brightness: 3,
      ...(look.ticket ? { border: 1, borderColor: 7, radius: 6, pad: 10 } : { pad: 4 }) },
    { id: 3, name: 'foot', x: IN, y: 230, w: W, h: 54, text: foot,
      ...(action ? { brightness: 3, border: 1, borderColor: 6, radius: 8, pad: 11 } : { brightness: 2, pad: 11 }) },
    { id: 4, name: 'rule', x: IN + 4, y: 47, w: W - 8, h: 2, text: ' ', border: 1, borderColor: look.alert ? 15 : 4, pad: 0 },
  ]
  if (look.alert) boxes.push({ id: 5, name: 'frame', x: 0, y: 0, w: 576, h: 288, text: ' ', border: 2, borderColor: 15, radius: 10, pad: 0 })
  return { boxes }
}

const signed = (n: number) => `${n < 0 ? '-' : '+'}${money(Math.abs(n))}`

export function positionLine(p: Position): string {
  const dir = p.side > 0 ? 'long' : 'short'
  const guard = p.existingStop !== undefined ? `stop ${price(p.existingStop)}` : 'NO STOP'
  const pnl = p.pnl !== undefined ? `  ${signed(p.pnl)}` : ''
  return `${sym(p.symbol)} ${dir} ${p.qty}${pnl}  ${guard}`
}

/** The session's open profit and loss across positions, when the exchange reported it. */
export function totalPnlLine(ps: Position[]): string | null {
  if (!ps.length || ps.some(p => p.pnl === undefined)) return null
  return `Open PnL ${signed(ps.reduce((n, p) => n + (p.pnl ?? 0), 0))}`
}

/** The cause of an error in a few plain words, with Binance's own reason but not its API path or code. */
export function errorWords(message: string): { head: string; body: string } {
  if (/-1021|timestamp for this request/i.test(message)) return { head: 'EXCHANGE CLOCK', body: "Our clock and Binance's drifted apart.\nIt resyncs by itself." }
  if (/not paired|\b401\b|unauthori[sz]ed/i.test(message)) return { head: 'NOT PAIRED', body: 'Open the Holdfast link again\nto pair this device.' }
  if (/too many|\b429\b/i.test(message)) return { head: 'BUSY', body: 'Too many requests.\nWait a minute.' }
  if (/failed to fetch|fetch failed|network|load failed/i.test(message)) return { head: 'OFFLINE', body: 'No connection to the Holdfast server.' }
  if (/calendar|\bics\b/i.test(message)) return { head: "CAN'T READ YOUR CALENDAR", body: message.slice(0, 160) }
  return { head: "CAN'T REACH THE EXCHANGE", body: message.replace(/^Binance\s+\/\S+:\s*(-?\d+\s+)?/, '').slice(0, 160) }
}

export function render(v: View): Screen {
  switch (v.kind) {
    case 'loading':
      return card('HOLDFAST', 'Reading your positions...', '')
    case 'error': {
      const e = errorWords(v.message)
      return card(e.head, e.body, 'Tap to try again')
    }
    case 'idle': {
      let head = 'NO MEETING IN THE NEXT 24 H'
      if (v.meeting) {
        const mins = Math.round((new Date(v.meeting.start).getTime() - v.now.getTime()) / 60000)
        head = mins <= 0 ? `NOW  ${v.meeting.title}` : mins <= 90 ? `IN ${mins} MIN  ${v.meeting.title}` : `NEXT ${hhmm(new Date(v.meeting.start))}  ${v.meeting.title}`
      }
      // Unprotected positions first: the line that needs a decision is the one read first.
      const byRisk = [...v.positions].sort((a, b) => Number(a.existingStop !== undefined) - Number(b.existingStop !== undefined))
      const total = totalPnlLine(v.positions)
      const body = byRisk.length ? [...byRisk.slice(0, total ? 3 : 4).map(positionLine), ...(total && v.positions.length > 1 ? [total] : [])].join('\n') : 'No open positions.'
      const unprotected = v.positions.some(p => p.existingStop === undefined)
      const foot = !v.positions.length ? ''
        : !unprotected ? 'All positions have stops'
        : v.lastCap ? `Tap: use your ${money(v.lastCap)} cap   Hold: say another`
        : 'Hold ring and say your loss cap'
      return card(head.slice(0, 44), body, foot)
    }
    case 'listening':
      return card('LISTENING', 'Say your loss cap, for example\n"cap my loss at three hundred"', 'Release to read it back')
    case 'thinking':
      return card('WORKING IT OUT', v.heard ? `"${v.heard.slice(0, 120)}"` : '', '')
    case 'readback': {
      const ls = v.plan.lines
      // Show cents when whole dollars would add up past the cap, so the card never seems to break it.
      const cents = ls.reduce((n, l) => n + Math.round(l.lossAtStop), 0) > v.plan.cap
      const loss = (x: number) => cents ? `$${x.toFixed(2)}` : money(x)
      // The tap places every line, so none is hidden: past three, the rest are named on one line.
      const lines = (ls.length > 3 ? ls.slice(0, 2) : ls).map(l => `${sym(l.symbol)}  ${l.action === 'keep' ? 'keep stop' : 'stop'} ${price(l.stop)}  -${loss(l.lossAtStop)}`)
      if (ls.length > 3) lines.push(`+${ls.length - 2} more stops: ${ls.slice(2).map(l => sym(l.symbol)).join(', ')}`.slice(0, 46))
      const note = v.plan.lines.some(l => l.nearLiquidation)
        ? `Stops sit just inside liquidation (-${money(v.plan.totalLoss)}).\nA one-minute crash can still beat them.`
        : 'all stops on mark, close-only'
      return card(`YOUR PLAN  cap ${money(v.plan.cap)}`, `${lines.join('\n')}\n${note}`, 'Tap: put on exchange   Swipe down: cancel')
    }
    case 'rejected':
      return card('NOT PLACED', v.reason.slice(0, 160), 'Hold to try another cap')
    case 'armed': {
      const ids = v.placed.map(p => `${sym(p.symbol)} stop ${price(Number(p.triggerPrice))}  #${p.algoId}`).concat(v.kept.map(s => `${sym(s)} existing stop kept`))
      return card(v.until ? `ON BINANCE  meeting ends ${hhmm(v.until)}` : 'ON BINANCE', `${ids.slice(0, 3).join('\n')}\nThey stay on the exchange, even if\nthe glasses or phone die.`, 'Quiet unless a position nears liquidation', { ticket: true })
    }
    case 'recap': {
      const r = v.recap
      const filled = new Set(r.fills.map(f => f.symbol))
      const lines = [...filled].map(symbol => {
        const fs = r.fills.filter(f => f.symbol === symbol)
        const qty = fs.reduce((n, f) => n + f.qty, 0)
        const pnl = fs.reduce((n, f) => n + f.realizedPnl, 0)
        return `${sym(symbol)} stop filled ${price(fs[fs.length - 1].price)}  ${pnl < 0 ? '-' : '+'}${money(Math.abs(pnl))}${qty ? '' : ''}`
      })
      for (const p of r.positions.filter(p => !filled.has(p.symbol))) lines.push(`${sym(p.symbol)} still open, ${p.existingStop !== undefined ? `stop ${price(p.existingStop)}` : 'NO STOP'}`)
      const used = r.realized < 0 && v.cap ? `Loss used: ${money(-r.realized)} of your ${money(v.cap)}` : r.fills.length ? `Realized: ${r.realized < 0 ? '-' : '+'}${money(Math.abs(r.realized))}` : 'Nothing filled while you were away.'
      return card(`WHILE AWAY  ${hhmm(v.from)}-${hhmm(v.to)}`, `${lines.slice(0, 3).join('\n')}\n${used}`, 'Tap: back to positions')
    }
    case 'alertSet': {
      const a = v.alert
      const away = v.mark ? `\nnow ${price(v.mark)}, ${(Math.abs(v.mark - a.price) / v.mark * 100).toFixed(1)}% away` : ''
      return card('ALERT SET', `${sym(a.symbol)} ${a.direction} ${price(a.price)}${away}\nThe server watches it, even with the app closed.`, 'Tap: back to positions')
    }
    case 'alertFired': {
      const a = v.alert
      return card(`${sym(a.symbol)} ${a.direction.toUpperCase()} ${price(a.price)}  your alert`, `now ${price(a.mark)}`, v.holding ? 'Tap: close half   Swipe down: dismiss' : 'Tap: back to positions')
    }
    case 'closed':
      return card(`${sym(v.symbol)}  HALF CLOSED`, `${v.qty} at ${v.avgPrice}\norder #${v.orderId}\nThe rest keeps its stop.`, 'Tap: back to positions', { ticket: true })
    case 'warning': {
      const w = v.warning
      const when = w.minutes === null ? `within ${(w.distance * 100).toFixed(1)}% of liquidation` : `LIQ IN ~${w.minutes} MIN at this pace`
      return card(`${sym(w.symbol)}  ${when}`, 'Your stop is still resting on the exchange.', 'Tap: close half now   Swipe down: let it work', { alert: true })
    }
  }
}
