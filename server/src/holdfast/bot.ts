// The Telegram side of Holdfast: the same card, cap and alerts as the glasses, in the user's own chat.
// An Even Hub app can't show anything while another app is open on the glasses, but the Even app can
// show Telegram notifications on G2, so these messages are how Holdfast reaches the wearer then.
// On a private setup only the owner's chat is answered; on the public demo account any chat can try it.
import { parseAlert, type Alerts } from './alerts.js'
import type { Meeting } from './calendar.js'
import { RateLimit } from './guard.js'
import { parseSpokenPlan } from './parse.js'
import type { Plan, Position } from './plan.js'
import type { Session } from './session.js'
import type { Button, Telegram } from './telegram.js'

export type BotDeps = {
  tg: Telegram
  session: Session
  ownerChat: string
  demo: boolean
  meeting: () => Promise<Meeting | null>
  closes: (symbol: string) => Promise<number[]>
  symbols?: () => Promise<Set<string>>
  alerts?: Alerts
  /** Called after stops are placed, so the recap goes out once the meeting ends. */
  onArmed?: (a: { symbols: string[]; cap: number }) => Promise<void>
  defaultCap: number
  now?: () => number
}

const sym = (s: string) => s.replace(/USDT$/, '')
const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString('en-US')}`
const signed = (n: number) => `${n < 0 ? '-' : '+'}${money(n)}`
const price = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 8 })
const hhmm = (d: Date) => d.toISOString().slice(11, 16) + ' UTC'
const HELP = 'Say a loss cap, like "cap my loss at 100", or an alert, like "tell me if ETH drops below 1600". /status shows your positions.'

export function cardText(meeting: Meeting | null, positions: Position[], now: number): string {
  let head = 'NO MEETING IN THE NEXT 24 H'
  if (meeting) {
    const mins = Math.round((meeting.start.getTime() - now) / 60_000)
    head = mins <= 0 ? `NOW  ${meeting.title}` : mins <= 90 ? `IN ${mins} MIN  ${meeting.title}` : `NEXT ${hhmm(meeting.start)}  ${meeting.title}`
  }
  const lines = [...positions]
    .sort((a, b) => Number(a.existingStop !== undefined) - Number(b.existingStop !== undefined))
    .map(p => `${sym(p.symbol)} ${p.side > 0 ? 'long' : 'short'} ${p.qty}${p.pnl !== undefined ? `  ${signed(p.pnl)}` : ''}  ${p.existingStop !== undefined ? `stop ${price(p.existingStop)}` : 'NO STOP'}`)
  const total = positions.length > 1 && positions.every(p => p.pnl !== undefined) ? [`Open PnL ${signed(positions.reduce((n, p) => n + (p.pnl ?? 0), 0))}`] : []
  return [`Holdfast · ${head}`, ...(lines.length ? lines : ['No open positions.']), ...total].join('\n')
}

export function readbackText(plan: Extract<Plan, { ok: true }>): string {
  const lines = plan.lines.map(l => `${sym(l.symbol)} ${l.action === 'keep' ? 'keep stop' : 'stop'} ${price(l.stop)}  -${money(l.lossAtStop)}`)
  const near = plan.lines.some(l => l.nearLiquidation) ? '\nThese stops sit just inside liquidation; a one-minute crash can still beat them.' : ''
  return `Your plan, cap ${money(plan.cap)}:\n${lines.join('\n')}\nIf every stop fills: -${money(plan.totalLoss)}. Close-only stops on the mark price.${near}`
}

export class Bot {
  /** Demo chats that pressed Start, by when they last wrote: they get pushes for two hours after. */
  private demoChats = new Map<string, number>()
  private limit: RateLimit

  constructor(private d: BotDeps) {
    this.limit = new RateLimit(20, 60_000, () => this.now())
  }

  private now() { return this.d.now?.() ?? Date.now() }

  allowed(chat: string) { return chat === this.d.ownerChat || this.d.demo }

  /** Who gets pushes (warnings, alerts, the heads-up, the recap). */
  recipients(): string[] {
    const cutoff = this.now() - 2 * 3600_000
    for (const [c, t] of this.demoChats) if (t < cutoff) this.demoChats.delete(c)
    return [this.d.ownerChat, ...[...this.demoChats.keys()].filter(c => c !== this.d.ownerChat)]
  }

  private seen(chat: string) {
    if (this.d.demo && chat !== this.d.ownerChat && this.demoChats.size < 500) this.demoChats.set(chat, this.now())
  }

  /** The card plus its one button, for /status and for the heads-up before a meeting. */
  async card(): Promise<{ text: string; buttons: Button[]; meeting: Meeting | null; unprotected: boolean }> {
    const [meeting, positions] = await Promise.all([this.d.meeting(), this.d.session.snapshot()])
    const unprotected = positions.some(p => p.existingStop === undefined)
    const buttons = unprotected ? [{ text: `Use your ${money(this.d.defaultCap)} cap`, data: `cap:${this.d.defaultCap}` }] : []
    return { text: cardText(meeting, positions, this.now()), buttons, meeting, unprotected }
  }

  async onMessage(chat: string, text: string): Promise<void> {
    if (!this.allowed(chat) || !this.limit.allow(chat)) return
    this.seen(chat)
    const t = text.trim().slice(0, 500)
    if (/^\/(start|status)\b/i.test(t) || /^status$/i.test(t)) {
      const c = await this.card()
      const help = /^\/start/i.test(t) ? `\n\n${HELP}` : ''
      await this.d.tg.send(chat, `${c.text}${c.unprotected ? '' : '\nEvery position has a stop.'}${help}`, c.buttons)
      return
    }
    if (this.d.alerts) {
      const listed = this.d.symbols ? await this.d.symbols() : new Set<string>()
      const alert = parseAlert(t, s => listed.has(s))
      if (alert && 'error' in alert) { await this.d.tg.send(chat, alert.error); return }
      if (alert) {
        const [mark] = (await this.d.closes(alert.symbol)).slice(-1)
        if (mark !== undefined && (alert.direction === 'below' ? mark <= alert.price : mark >= alert.price)) {
          await this.d.tg.send(chat, `${sym(alert.symbol)} is already ${alert.direction} ${price(alert.price)} (now ${price(mark)}). Pick a price it hasn't reached.`)
          return
        }
        this.d.alerts.add(alert)
        const away = mark ? `, now ${price(mark)}, ${(Math.abs(mark - alert.price) / mark * 100).toFixed(1)}% away` : ''
        await this.d.tg.send(chat, `Alert set: ${sym(alert.symbol)} ${alert.direction} ${price(alert.price)}${away}. The server watches it, even with the glasses app closed.`)
        return
      }
    }
    const parsed = parseSpokenPlan(t)
    if ('cap' in parsed) return this.propose(chat, parsed.cap)
    await this.d.tg.send(chat, HELP)
  }

  private async propose(chat: string, cap: number, edit?: number): Promise<void> {
    const r = await this.d.session.propose(cap)
    const text = r.plan.ok ? readbackText(r.plan) : `Nothing placed: ${r.plan.reason}`
    const buttons = r.plan.ok && r.planId ? [{ text: 'Place on Binance', data: `arm:${r.planId}` }, { text: 'Cancel', data: 'cancel' }] : []
    if (edit !== undefined) await this.d.tg.edit(chat, edit, text, buttons)
    else await this.d.tg.send(chat, text, buttons)
  }

  /** Returns true when it handled the button. */
  async onButton(chat: string, messageId: number, callbackId: string, data: string): Promise<boolean> {
    if (!this.allowed(chat)) return false
    this.seen(chat)
    const cap = /^cap:(\d{1,8})$/.exec(data)
    const arm = /^arm:([a-f0-9]{12})$/.exec(data)
    if (cap) {
      await this.d.tg.answer(callbackId, 'Working out the stops')
      await this.propose(chat, Number(cap[1]), messageId)
      return true
    }
    if (arm) {
      try {
        const r = await this.d.session.arm(arm[1])
        await this.d.tg.answer(callbackId, 'On Binance')
        const ids = r.placed.map(p => `${sym(p.symbol)} stop ${price(Number(p.triggerPrice))}  #${p.algoId}`).concat(r.kept.map(s => `${sym(s)} existing stop kept`))
        await this.d.tg.edit(chat, messageId, `On Binance${this.d.demo ? ' (demo account)' : ''}:\n${ids.join('\n')}\nThey stay on Binance even if this chat, the glasses or our server go away.`)
        await this.d.onArmed?.({ symbols: r.symbols, cap: r.cap })
      } catch (e) {
        await this.d.tg.answer(callbackId, 'Not placed')
        await this.d.tg.edit(chat, messageId, `Nothing placed: ${(e as Error).message}`)
      }
      return true
    }
    if (data === 'cancel') {
      await this.d.tg.answer(callbackId, 'Cancelled')
      await this.d.tg.edit(chat, messageId, 'Cancelled. Nothing was placed.')
      return true
    }
    return false
  }
}
