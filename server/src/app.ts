import { Hono } from 'hono'
import { cors } from 'hono/cors'

// HTTP API used by the glasses app. Keys live only here, never in the app.
export function buildApp() {
  const app = new Hono()
  app.use('/api/*', cors({ origin: '*', allowMethods: ['GET', 'POST'], allowHeaders: ['Content-Type', 'Authorization'] }))
  app.get('/api/health', c => c.json({ ok: true, time: new Date().toISOString() }))
  return app
}
