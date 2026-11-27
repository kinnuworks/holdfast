import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { holdfastRoutes, type HoldfastDeps } from './holdfast/routes.js'

// HTTP API used by the glasses app. Keys live only here, never in the app.
export function buildApp(deps?: HoldfastDeps) {
  const app = new Hono()
  app.use('/api/*', cors({ origin: '*', allowMethods: ['GET', 'POST'], allowHeaders: ['Content-Type', 'Authorization'] }))
  app.get('/api/health', c => c.json({ ok: true, time: new Date().toISOString(), exchange: !!deps?.session }))
  if (deps) app.route('/api/hf', holdfastRoutes(deps))
  return app
}
