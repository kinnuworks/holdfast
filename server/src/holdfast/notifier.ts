// Watches on the server, so warnings and the recap go out even when the glasses app is closed.
// Warnings: the same frozen rule as the glasses, at most one per symbol per 10 minutes.
// Recap: once, after the meeting the stops were armed for has ended.
import type { Alerts } from './alerts.js'
import type { Bot } from './bot.js'
import type { Session } from './session.js'
import { recapText, warningText, type Telegram } from './telegram.js'
import { liquidationWarning } from './warn.js'

export type Armed = { at: number; until: number; symbols: string[]; cap: number }

export class Notifier {
  private lastWarned = new Map<string, number>()
  private armed: Armed | null = null

  constructor(
    private session: Session,
    private tg: Telegram,
    private chatId: string,
    private closes: (symbol: string) => Promise<number[]>,
    private now = () => Date.now(),
    private alerts?: Alerts,
    private bot?: Bot,
  ) {}

  private headsUpSent = new Set<string>()

  private async sendAll(text: string, buttons: Parameters<Telegram['send']>[2] = []) {
    for (const chat of this.bot?.recipients() ?? [this.chatId]) {
      await this.tg.send(chat, text, buttons).catch(e => console.error(`telegram send to ${chat}: ${e.message}`))
    }
  }

  /** Called when a plan is armed before a meeting. */
  armedFor(a: Armed) { this.armed = a }

  async tick(): Promise<string[]> {
    const sent: string[] = []
    // Five minutes before a meeting, the same card as the glasses, once, when a position has no stop.
    if (this.bot) {
      const c = await this.bot.card()
      const start = c.meeting?.start.getTime()
      if (start !== undefined && start > this.now() && start - this.now() <= 5 * 60_000 && c.unprotected) {
        const key = c.meeting!.start.toISOString()
        if (!this.headsUpSent.has(key)) {
          this.headsUpSent.add(key)
          if (this.headsUpSent.size > 200) this.headsUpSent.clear()
          await this.sendAll(c.text, c.buttons)
          sent.push('heads-up')
        }
      }
    }
    for (const p of await this.session.snapshot()) {
      const w = liquidationWarning(p.side, p.liq, await this.closes(p.symbol))
      if (!w) continue
      if (this.now() - (this.lastWarned.get(p.symbol) ?? 0) < 10 * 60_000) continue
      this.lastWarned.set(p.symbol, this.now())
      await this.sendAll(warningText({ symbol: p.symbol, side: p.side, ...w }), [{ text: `Close half of ${p.symbol.replace(/USDT$/, '')}`, data: `half:${p.symbol}` }])
      sent.push(`warn:${p.symbol}`)
    }
    if (this.alerts) {
      const marks: Record<string, number> = {}
      for (const sym of this.alerts.symbols()) { const [m] = (await this.closes(sym)).slice(-1); if (m !== undefined) marks[sym] = m }
      for (const f of this.alerts.check(marks)) {
        const coin = f.symbol.replace(/USDT$/, '')
        await this.sendAll(`Holdfast: ${coin} is ${f.direction} ${f.price.toLocaleString('en-US')} (your alert). Now ${f.mark.toLocaleString('en-US')}.`, [{ text: `Close half of ${coin}`, data: `half:${f.symbol}` }])
        sent.push(`alert:${f.symbol}`)
      }
    }
    if (this.armed && this.now() >= this.armed.until) {
      const a = this.armed
      this.armed = null
      await this.sendAll(recapText(await this.session.recap(a.at, a.symbols), a.cap))
      sent.push('recap')
    }
    return sent
  }
}
