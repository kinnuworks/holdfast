import type { Bot } from './bot.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { parseAlert, type Alerts } from './alerts.js'
import { fetchIcs, upcomingMeetings, type Meeting } from './calendar.js'
import { RateLimit, Slots, tokenMatches, clientAddress } from './guard.js'
import { parseSpokenPlan } from './parse.js'
import { Session } from './session.js'
import type { Notifier } from './notifier.js'
import type { Telegram, Update } from './telegram.js'
import { liquidationWarning } from './warn.js'

export type HoldfastDeps = {
  session: Session | null            // null when no exchange key is configured
  token: string | undefined          // the paired glasses send this as a Bearer token
  icsUrl?: string
  demo?: boolean                     // the public demo account: allows /demo-reset
  closes: (symbol: string) => Promise<number[]>
  transcribe?: (pcm: Uint8Array) => Promise<string>
  now?: () => Date
  notifier?: Notifier
  alerts?: Alerts
  /** Symbols the exchange lists, for spoken alerts on coins without a nickname. */
  symbols?: () => Promise<Set<string>>
  /** Calls per minute per address on /api/hf (default 120). */
  rateLimit?: number
}

export const MAX_CAP = 10_000_000
const STT_MAX_BYTES = 1_000_000 // about 30 seconds of 16 kHz, 16-bit mono audio
const JSON_MAX_BYTES = 16_000
const HALF_COOLDOWN_MS = 30_000

export function holdfastRoutes(d: HoldfastDeps) {
  const r = new Hono()
  const limiter = new RateLimit(d.rateLimit ?? 120, 60_000)
  const speech = new Slots(2)
  const lastHalf = new Map<string, number>()
  const now = () => (d.now?.() ?? new Date()).getTime()

  r.use('*', async (c, next) => {
    if (!d.token) return c.json({ error: 'server has no pairing token set (HOLDFAST_TOKEN)' }, 503)
    const auth = c.req.header('Authorization') ?? ''
    if (!tokenMatches(auth.startsWith('Bearer ') ? auth.slice(7) : undefined, d.token)) return c.json({ error: 'not paired' }, 401)
    const ip = clientAddress(c.req.header('x-real-ip'), c.req.header('x-forwarded-for'))
    if (!limiter.allow(ip)) return c.json({ error: 'too many requests; try again in a minute' }, 429)
    if (!d.session && !c.req.path.endsWith('/stt')) return c.json({ error: 'no exchange key on the server (BINANCE_FUTURES_TESTNET_API_KEY)' }, 503)
    await next()
  })
  const smallBody = bodyLimit({ maxSize: JSON_MAX_BYTES, onError: c => c.json({ error: 'request too large' }, 413) })
  r.onError((err, c) => c.json({ error: err.message }, 502))

  r.get('/config', c => c.json({ demo: !!d.demo }))

  r.post('/demo-reset', async c => {
    if (!d.demo) return c.json({ error: 'only on the public demo account' }, 403)
    return c.json({ removed: await d.session!.resetDemo() })
  })

  r.get('/state', async c => {
    let meeting: Meeting | null = null
    if (d.icsUrl) meeting = upcomingMeetings(await fetchIcs(d.icsUrl), new Date(now()))[0] ?? null
    const positions = await d.session!.snapshot()
    return c.json({ now: new Date(now()).toISOString(), meeting, positions })
  })

  r.post('/plan', smallBody, async c => {
    const body = await c.req.json<{ transcript?: unknown; cap?: unknown }>()
    let cap: number
    if (body.cap !== undefined) {
      if (typeof body.cap !== 'number' || !Number.isFinite(body.cap) || body.cap <= 0 || body.cap > MAX_CAP) return c.json({ error: 'the cap must be a positive number of dollars' }, 422)
      cap = body.cap
    } else {
      const said = typeof body.transcript === 'string' ? body.transcript.slice(0, 500) : ''
      // "Tell me if ETH drops below sixteen hundred" is an alert, not a cap.
      if (d.alerts) {
        const listed = d.symbols ? await d.symbols() : new Set<string>()
        const alert = parseAlert(said, sym => listed.has(sym))
        if (alert && 'error' in alert) return c.json({ error: alert.error }, 422)
        if (alert) {
          const [mark] = (await d.closes(alert.symbol)).slice(-1)
          const coin = alert.symbol.replace(/USDT$/, '')
          if (mark !== undefined && (alert.direction === 'below' ? mark <= alert.price : mark >= alert.price)) {
            return c.json({ error: `${coin} is already ${alert.direction} ${alert.price.toLocaleString('en-US')} (now ${mark.toLocaleString('en-US', { maximumFractionDigits: 2 })}). Pick a price it hasn't reached.` }, 422)
          }
          return c.json({ alert: d.alerts.add(alert), mark: mark ?? null })
        }
      }
      const parsed = parseSpokenPlan(said)
      if ('error' in parsed) return c.json({ error: parsed.error }, 422)
      if (parsed.cap > MAX_CAP) return c.json({ error: 'that cap is larger than Holdfast handles' }, 422)
      cap = parsed.cap
    }
    return c.json(await d.session!.propose(cap))
  })

  r.post('/arm', smallBody, async c => {
    const { planId } = await c.req.json<{ planId?: unknown }>()
    if (typeof planId !== 'string' || !/^[a-f0-9]{12}$/.test(planId)) return c.json({ error: 'unknown plan' }, 422)
    const armed = await d.session!.arm(planId)
    // If a meeting is coming up, the server sends the recap to Telegram once it has ended.
    if (d.notifier && d.icsUrl) {
      const next = upcomingMeetings(await fetchIcs(d.icsUrl), new Date(now() - 5 * 60_000))[0]
      if (next && next.start.getTime() - now() < 90 * 60_000) d.notifier.armedFor({ at: now(), until: next.end.getTime(), symbols: armed.symbols, cap: armed.cap })
    }
    return c.json(armed)
  })

  r.get('/watch', async c => {
    const positions = await d.session!.snapshot()
    const warnings = []
    for (const p of positions) {
      const w = liquidationWarning(p.side, p.liq, await d.closes(p.symbol))
      if (w) warnings.push({ symbol: p.symbol, side: p.side, ...w })
    }
    let alerts: unknown[] = []
    if (d.alerts) {
      const marks: Record<string, number> = {}
      for (const sym of d.alerts.symbols()) { const [m] = (await d.closes(sym)).slice(-1); if (m !== undefined) marks[sym] = m }
      d.alerts.check(marks)
      alerts = d.alerts.recent()
    }
    return c.json({ warnings, alerts })
  })

  r.get('/recap', async c => {
    const since = Number(c.req.query('since'))
    const symbols = (c.req.query('symbols') ?? '').split(',').filter(x => /^[A-Z0-9]{2,20}$/.test(x)).slice(0, 10)
    if (!(since > 0) || !symbols.length) return c.json({ error: 'recap needs since (ms) and symbols' }, 422)
    return c.json(await d.session!.recap(since, symbols))
  })

  r.post('/close-half', smallBody, async c => {
    const { symbol } = await c.req.json<{ symbol?: unknown }>()
    if (typeof symbol !== 'string' || !/^[A-Z0-9]{2,20}$/.test(symbol)) return c.json({ error: 'unknown symbol' }, 422)
    // One half-close per symbol per 30 seconds, so a double tap or a retry can't close the whole position.
    const last = lastHalf.get(symbol) ?? 0
    if (now() - last < HALF_COOLDOWN_MS) return c.json({ error: `${symbol} was just halved; wait a moment` }, 429)
    lastHalf.set(symbol, now())
    return c.json(await d.session!.closeHalf(symbol))
  })

  r.post('/stt', bodyLimit({ maxSize: STT_MAX_BYTES, onError: c => c.json({ error: 'that recording is too long' }, 413) }), async c => {
    if (!d.transcribe) return c.json({ error: 'no speech-to-text configured on the server' }, 503)
    const pcm = new Uint8Array(await c.req.arrayBuffer())
    if (pcm.length < 3200) return c.json({ error: 'too short to hear anything' }, 422)
    let transcript: string | null
    try {
      transcript = await speech.run(() => d.transcribe!(pcm))
    } catch (e) {
      if (/silence|too short/.test((e as Error).message)) return c.json({ error: 'heard only silence' }, 422)
      throw e
    }
    if (transcript === null) return c.json({ error: 'busy listening to someone else; try again' }, 429)
    return c.json({ transcript })
  })
  return r
}

export type TelegramDeps = { tg: Telegram; chatId: string; secret: string; session: Session | null; now?: () => number; bot?: Bot; demo?: boolean }

/** Telegram's webhook: only with the secret header; the owner's chat (any chat on the public demo); the bot's commands and buttons. */
export function telegramRoutes(d: TelegramDeps) {
  const r = new Hono()
  const last = new Map<string, number>()
  const now = () => d.now?.() ?? Date.now()
  r.post('/webhook', bodyLimit({ maxSize: 64_000 }), async c => {
    if (c.req.header('X-Telegram-Bot-Api-Secret-Token') !== d.secret) return c.json({ ok: false }, 401)
    const u = await c.req.json<Update>()
    // Owner's chat only, except on the public demo account, where any chat can try it.
    const allowed = (chat: number) => String(chat) === d.chatId || !!d.demo
    if (u.message?.text && d.bot) {
      if (allowed(u.message.chat.id)) await d.bot.onMessage(String(u.message.chat.id), u.message.text).catch(e => console.error(`telegram bot: ${e.message}`))
      return c.json({ ok: true })
    }
    const q = u.callback_query
    if (!q?.message || !allowed(q.message.chat.id)) return c.json({ ok: true }) // anyone else: ignored
    if (d.bot && await d.bot.onButton(String(q.message.chat.id), q.message.message_id, q.id, q.data ?? '').catch(e => { console.error(`telegram bot: ${e.message}`); return true })) return c.json({ ok: true })
    const m = /^half:([A-Z0-9]{2,20})$/.exec(q.data ?? '')
    if (!m || !d.session) { await d.tg.answer(q.id, 'Nothing to do'); return c.json({ ok: true }) }
    const symbol = m[1]
    if (now() - (last.get(symbol) ?? 0) < 30_000) { await d.tg.answer(q.id, 'Already done a moment ago'); return c.json({ ok: true }) }
    last.set(symbol, now())
    try {
      const r2 = await d.session.closeHalf(symbol)
      await d.tg.answer(q.id, 'Closed half')
      await d.tg.edit(String(q.message.chat.id), q.message.message_id, `Holdfast: closed half of ${symbol.replace(/USDT$/, '')}: ${r2.executedQty} at ${r2.avgPrice}, order #${r2.orderId}. The rest keeps its stop.`)
    } catch (e) {
      await d.tg.answer(q.id, `Not done: ${(e as Error).message}`.slice(0, 190))
    }
    return c.json({ ok: true })
  })
  return r
}
