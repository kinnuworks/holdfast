import { Hono } from 'hono'
import { fetchIcs, upcomingMeetings, type Meeting } from './calendar.js'
import { parseSpokenPlan } from './parse.js'
import { Session } from './session.js'
import { liquidationWarning } from './warn.js'

export type HoldfastDeps = {
  session: Session | null            // null when no exchange key is configured
  token: string | undefined          // the paired glasses send this as a Bearer token
  icsUrl?: string
  demo?: boolean                     // the public demo account: allows /demo-reset
  closes: (symbol: string) => Promise<number[]>
  transcribe?: (pcm: Uint8Array) => Promise<string>
  now?: () => Date
}

export function holdfastRoutes(d: HoldfastDeps) {
  const r = new Hono()
  r.use('*', async (c, next) => {
    if (!d.token) return c.json({ error: 'server has no pairing token set (HOLDFAST_TOKEN)' }, 503)
    if (c.req.header('Authorization') !== `Bearer ${d.token}`) return c.json({ error: 'not paired' }, 401)
    if (!d.session && !c.req.path.endsWith('/stt')) return c.json({ error: 'no exchange key on the server (BINANCE_FUTURES_TESTNET_API_KEY)' }, 503)
    await next()
  })
  r.onError((err, c) => c.json({ error: err.message }, 502))

  r.get('/config', c => c.json({ demo: !!d.demo }))

  r.post('/demo-reset', async c => {
    if (!d.demo) return c.json({ error: 'only on the public demo account' }, 403)
    return c.json({ removed: await d.session!.resetDemo() })
  })

  r.get('/state', async c => {
    const now = d.now?.() ?? new Date()
    let meeting: Meeting | null = null
    if (d.icsUrl) meeting = upcomingMeetings(await fetchIcs(d.icsUrl), now)[0] ?? null
    const positions = await d.session!.snapshot()
    return c.json({ now: now.toISOString(), meeting, positions })
  })

  r.post('/plan', async c => {
    const body = await c.req.json<{ transcript?: string; cap?: number }>()
    let cap = body.cap
    if (cap === undefined) {
      const parsed = parseSpokenPlan(body.transcript ?? '')
      if ('error' in parsed) return c.json({ error: parsed.error }, 422)
      cap = parsed.cap
    }
    return c.json(await d.session!.propose(cap))
  })

  r.post('/arm', async c => {
    const { planId } = await c.req.json<{ planId: string }>()
    return c.json(await d.session!.arm(planId))
  })

  r.get('/watch', async c => {
    const positions = await d.session!.snapshot()
    const warnings = []
    for (const p of positions) {
      const w = liquidationWarning(p.side, p.liq, await d.closes(p.symbol))
      if (w) warnings.push({ symbol: p.symbol, side: p.side, ...w })
    }
    return c.json({ warnings })
  })

  r.post('/close-half', async c => {
    const { symbol } = await c.req.json<{ symbol: string }>()
    return c.json(await d.session!.closeHalf(symbol))
  })

  r.post('/stt', async c => {
    if (!d.transcribe) return c.json({ error: 'no speech-to-text configured on the server' }, 503)
    const pcm = new Uint8Array(await c.req.arrayBuffer())
    if (pcm.length < 3200) return c.json({ error: 'too short to hear anything' }, 422)
    return c.json({ transcript: await d.transcribe(pcm) })
  })
  return r
}
