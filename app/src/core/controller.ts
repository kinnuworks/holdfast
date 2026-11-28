// The Holdfast loop: what the glasses show and what each gesture does.
import { ApiError, type Api, type FiredAlert, type Warning } from './api'
import { render, type View } from './cards'
import type { Input, Screen } from './screen'

export interface Mic {
  start(): Promise<void>
  stop(): Promise<Uint8Array>
}

/** How the user gives a plan when there is no microphone (the browser preview). */
export type TypedPlan = () => Promise<string | null>

export type Store = { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> }

export class Controller {
  view: View = { kind: 'loading' }
  private planId: string | null = null
  private lastCap: number | null = null
  private meetingEnd: Date | null = null
  private armed: { at: Date; symbols: string[]; cap: number; until: Date } | null = null
  private busy = false
  private shownAlerts = new Set<string>()
  private positionsHeld = new Set<string>()
  private pendingRelease = false

  constructor(
    private api: Api,
    private show: (s: Screen) => void,
    private opts: { mic?: Mic; typed?: TypedPlan; store: Store; now?: () => Date },
  ) {}

  private now() { return this.opts.now?.() ?? new Date() }

  private set(v: View) {
    this.view = v
    this.show(render(v))
  }

  async start() {
    const saved = await this.opts.store.get('hf-last-cap')
    this.lastCap = saved ? Number(saved) || null : null
    this.set({ kind: 'loading' })
    await this.refresh()
  }

  /** Quiet refreshes (from the timer) leave the card alone on failure and let the caller retry. */
  async refresh(quiet = false) {
    try {
      const s = await this.api.state()
      this.meetingEnd = s.meeting ? new Date(s.meeting.end) : null
      this.positionsHeld = new Set(s.positions.map(p => p.symbol))
      this.set({ kind: 'idle', meeting: s.meeting, positions: s.positions, now: this.now(), lastCap: this.lastCap })
    } catch (e) {
      if (quiet) throw e
      this.set({ kind: 'error', message: (e as Error).message })
    }
  }

  /** Called on a timer: the only thing allowed to interrupt is the liquidation warning. */
  async tick() {
    // Any resting card can be interrupted by a liquidation warning or a fired alert.
    if (this.busy || !['idle', 'armed', 'alertSet', 'closed', 'recap'].includes(this.view.kind)) return
    try {
      // Once the meeting the stops were armed for is over, say what happened while away.
      if (this.armed && this.now() >= this.armed.until) {
        const a = this.armed
        const recap = await this.api.recap(a.at.getTime(), a.symbols)
        this.armed = null // only once the recap is in hand, so a failed load is tried again
        this.set({ kind: 'recap', from: a.at, to: this.now(), recap, cap: a.cap })
        return
      }
      const { warnings, alerts = [] } = await this.api.watch()
      const fresh: FiredAlert | undefined = alerts.find(a => !this.shownAlerts.has(a.id))
      const w: Warning | undefined = warnings.sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0))[0]
      if (w) this.set({ kind: 'warning', warning: w })
      else if (fresh) {
        this.shownAlerts.add(fresh.id)
        this.set({ kind: 'alertFired', alert: fresh, holding: this.positionsHeld.has(fresh.symbol) })
      }
      else if (this.view.kind === 'idle') await this.refresh(true)
    } catch (e) {
      // A background poll that fails must not interrupt the meeting: the card stays and the next tick tries again.
      console.warn(`holdfast poll: ${(e as Error).message}`)
    }
  }

  async onInput(input: Input) {
    if (this.busy) {
      if (input.kind === 'long-release') this.pendingRelease = true
      return
    }
    this.busy = true
    try {
      await this.handle(input)
    } catch (e) {
      this.set({ kind: 'error', message: (e as Error).message })
    } finally {
      this.busy = false
    }
    if (this.pendingRelease && this.view.kind === 'listening') {
      this.pendingRelease = false
      await this.onInput({ kind: 'long-release', source: input.source })
    }
    this.pendingRelease = false
  }

  private async proposeFrom(input: { transcript?: string; cap?: number }) {
    this.set({ kind: 'thinking', heard: input.transcript })
    let result
    try {
      result = await this.api.plan(input)
    } catch (e) {
      // A cap the server couldn't read (or turned down) isn't a lost exchange: say what it heard and ask again.
      if (e instanceof ApiError && e.refused) { this.set({ kind: 'rejected', reason: e.message }); return }
      throw e
    }
    if ('alert' in result) { this.set({ kind: 'alertSet', alert: result.alert, mark: result.mark }); return }
    const { planId, plan } = result
    if (!plan.ok || !planId) { this.set({ kind: 'rejected', reason: plan.ok ? 'Nothing to place.' : plan.reason }); return }
    this.planId = planId
    this.set({ kind: 'readback', plan, heard: input.transcript })
  }

  private async listen() {
    if (this.opts.mic) {
      try {
        await this.opts.mic.start()
        this.set({ kind: 'listening' })
        return
      } catch (e) {
        if (!this.opts.typed) throw e // no microphone and no other way to give a plan
      }
    }
    const typed = await this.opts.typed?.()
    if (typed) await this.proposeFrom({ transcript: typed })
  }

  private async finishListening() {
    if (!this.opts.mic) return
    const pcm = await this.opts.mic.stop()
    this.set({ kind: 'thinking' })
    let transcript: string
    try {
      transcript = (await this.api.stt(pcm)).transcript
    } catch (e) {
      if (e instanceof ApiError && e.refused) { this.set({ kind: 'rejected', reason: `Didn't hear a cap: ${e.message}. Hold and say it again.` }); return }
      throw e
    }
    await this.proposeFrom({ transcript })
  }

  private async handle(input: Input) {
    const v = this.view
    switch (v.kind) {
      case 'error':
      case 'loading':
        if (input.kind === 'tap') await this.refresh()
        return
      case 'idle':
        if (input.kind === 'long') return this.listen()
        if (input.kind === 'tap' && this.lastCap && v.positions.some(p => p.existingStop === undefined)) return this.proposeFrom({ cap: this.lastCap })
        return
      case 'listening':
        if (input.kind === 'long-release' || input.kind === 'tap') return this.finishListening()
        return
      case 'readback':
        if (input.kind === 'tap' && this.planId) {
          const r = await this.api.arm(this.planId)
          this.planId = null
          this.lastCap = v.plan.cap
          await this.opts.store.set('hf-last-cap', String(v.plan.cap))
          if (this.meetingEnd) this.armed = { at: this.now(), symbols: v.plan.lines.map(l => l.symbol), cap: v.plan.cap, until: this.meetingEnd }
          this.set({ kind: 'armed', placed: r.placed, kept: r.kept, until: this.meetingEnd })
        } else if (input.kind === 'down') {
          this.planId = null
          await this.refresh()
        }
        return
      case 'rejected':
        if (input.kind === 'long') return this.listen()
        if (input.kind === 'tap') await this.refresh()
        return
      case 'alertFired':
        if (input.kind === 'tap' && v.holding) {
          const r = await this.api.closeHalf(v.alert.symbol)
          this.set({ kind: 'closed', symbol: v.alert.symbol, qty: r.executedQty, avgPrice: r.avgPrice, orderId: r.orderId })
        } else if (input.kind === 'tap' || input.kind === 'down') await this.refresh()
        return
      case 'armed':
      case 'closed':
      case 'recap':
      case 'alertSet':
        if (input.kind === 'tap') await this.refresh()
        return
      case 'warning':
        if (input.kind === 'tap') {
          const r = await this.api.closeHalf(v.warning.symbol)
          this.set({ kind: 'closed', symbol: v.warning.symbol, qty: r.executedQty, avgPrice: r.avgPrice, orderId: r.orderId })
        } else if (input.kind === 'down') await this.refresh()
        return
      default:
        return
    }
  }
}
