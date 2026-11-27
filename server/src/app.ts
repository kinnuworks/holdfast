import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { holdfastRoutes, telegramRoutes, type HoldfastDeps, type TelegramDeps } from './holdfast/routes.js'
import { sampleIcs } from './holdfast/sample-calendar.js'

// HTTP API used by the glasses app. Keys live only here, never in the app.
export function buildApp(deps?: HoldfastDeps, telegram?: TelegramDeps) {
  const app = new Hono()
  app.use('/api/*', cors({ origin: '*', allowMethods: ['GET', 'POST'], allowHeaders: ['Content-Type', 'Authorization'] }))
  app.get('/api/health', c => c.json({ ok: true, time: new Date().toISOString(), exchange: !!deps?.session }))
  // The public demo's own pairing, so the bare URL works for anyone. Its token is shared in the
  // demo link anyway and only reaches a Binance demo account; a private deployment never answers this.
  app.get('/api/demo-pair', c => (deps?.demo && deps.token ? c.json({ token: deps.token, cap: 100 }) : c.json({ error: 'not a public demo' }, 404)))
  // The public demo's calendar, labelled "Sample" in every event.
  app.get('/demo/calendar.ics', c => c.body(sampleIcs(new Date()), 200, { 'Content-Type': 'text/calendar; charset=utf-8' }))
  if (deps) app.route('/api/hf', holdfastRoutes(deps))
  if (telegram) app.route('/tg', telegramRoutes(telegram))
  return app
}
