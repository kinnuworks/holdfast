import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildApp } from './app.js'
import { BinanceFutures } from './exchange/binance.js'
import { checkExchangeBase } from './holdfast/guard.js'
import { closedMarkCloses, loadFilters } from './holdfast/market.js'
import { Session } from './holdfast/session.js'
import { transcribePcm, warmUp } from './whisper.js'

const token = process.env.HOLDFAST_TOKEN
if (token !== undefined && token.length < 16) throw new Error('HOLDFAST_TOKEN must be at least 16 characters')

const hasKey = !!(process.env.BINANCE_FUTURES_TESTNET_API_KEY && process.env.BINANCE_FUTURES_TESTNET_SECRET)
if (!hasKey) console.warn('No Binance demo key: /api/hf answers 503 until BINANCE_FUTURES_TESTNET_API_KEY and _SECRET are set')
const base = checkExchangeBase(process.env.BINANCE_FUTURES_BASE, process.env)
const session = hasKey ? new Session(new BinanceFutures({
  key: process.env.BINANCE_FUTURES_TESTNET_API_KEY!, secret: process.env.BINANCE_FUTURES_TESTNET_SECRET!, base,
}), () => loadFilters(base)) : null

const app = buildApp({
  session,
  token,
  icsUrl: process.env.HOLDFAST_ICS_URL,
  demo: process.env.HOLDFAST_DEMO === '1',
  closes: s => closedMarkCloses(s, 6, base),
  transcribe: transcribePcm,
})

// The built glasses app is served from the same origin for the browser preview. The folder is
// resolved from this file, never from the working directory, and dotfiles are never served.
const appDist = process.env.APP_DIST ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'app', 'dist')
app.use('/*', async (c, next) => {
  if (c.req.path.split('/').some(seg => seg.startsWith('.'))) return c.notFound()
  await next()
})
app.use('/*', serveStatic({ root: relative(process.cwd(), appDist) || '.' }))

// Load the speech model now so the first spoken plan doesn't wait for it.
warmUp().then(() => console.log('speech model ready'), err => console.error('speech model failed to load:', err))

// Binance refuses some regions (HTTP 451); say so at start rather than on the first card.
fetch(`${base}/fapi/v1/ping`).then(r => console.log(`binance reachable: HTTP ${r.status}`), e => console.error(`binance unreachable: ${e.message}`))

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, info => console.log(`server listening on ${info.port}`))
