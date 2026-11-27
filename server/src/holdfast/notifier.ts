// Watches on the server, so warnings and the recap go out even when the glasses app is closed.
// Warnings: the same frozen rule as the glasses, at most one per symbol per 10 minutes.
// Recap: once, after the meeting the stops were armed for has ended.
import type { Alerts } from './alerts.js'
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
  ) {}

  /** Called when a plan is armed before a meeting. */
  armedFor(a: Armed) { this.armed = a }

  async tick(): Promise<string[]> {
    const sent: string[] = []
    for (const p of await this.session.snapshot()) {
      const w = liquidationWarning(p.side, p.liq, await this.closes(p.symbol))
      if (!w) continue
      if (this.now() - (this.lastWarned.get(p.symbol) ?? 0) < 10 * 60_000) continue
      this.lastWarned.set(p.symbol, this.now())
      await this.tg.send(this.chatId, warningText({ symbol: p.symbol, side: p.side, ...w }), [{ text: `Close half of ${p.symbol.replace(/USDT$/, '')}`, data: `half:${p.symbol}` }])
      sent.push(`warn:${p.symbol}`)
    }
    if (this.alerts) {
      const marks: Record<string, number> = {}
      for (const sym of this.alerts.symbols()) { const [m] = (await this.closes(sym)).slice(-1); if (m !== undefined) marks[sym] = m }
      for (const f of this.alerts.check(marks)) {
        const coin = f.symbol.replace(/USDT$/, '')
        await this.tg.send(this.chatId, `Holdfast: ${coin} is ${f.direction} ${f.price.toLocaleString('en-US')} (your alert). Now ${f.mark.toLocaleString('en-US')}.`, [{ text: `Close half of ${coin}`, data: `half:${f.symbol}` }])
        sent.push(`alert:${f.symbol}`)
      }
    }
    if (this.armed && this.now() >= this.armed.until) {
      const a = this.armed
      this.armed = null
      await this.tg.send(this.chatId, recapText(await this.session.recap(a.at, a.symbols), a.cap))
      sent.push('recap')
    }
    return sent
  }
}
