import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { buildApp } from './app.js'
import { BinanceFutures } from './exchange/binance.js'
import { closedMarkCloses, loadFilters } from './holdfast/market.js'
import { Session } from './holdfast/session.js'
import { transcribePcm, warmUp } from './whisper.js'

const hasKey = !!(process.env.BINANCE_FUTURES_TESTNET_API_KEY && process.env.BINANCE_FUTURES_TESTNET_SECRET)
if (!hasKey) console.warn('No Binance demo key: /api/hf answers 503 until BINANCE_FUTURES_TESTNET_API_KEY and _SECRET are set')
const base = process.env.BINANCE_FUTURES_BASE
const session = hasKey ? new Session(BinanceFutures.fromEnv(), () => loadFilters(base)) : null

const app = buildApp({
  session,
  token: process.env.HOLDFAST_TOKEN,
  icsUrl: process.env.HOLDFAST_ICS_URL,
  demo: process.env.HOLDFAST_DEMO === '1',
  closes: s => closedMarkCloses(s, 6, base),
  transcribe: transcribePcm,
})
// The built glasses app (app/dist) is served from the same origin for the browser preview.
app.use('/*', serveStatic({ root: process.env.APP_DIST ?? '../app/dist' }))

// Load the speech model now so the first spoken plan doesn't wait for it.
warmUp().then(() => console.log('speech model ready'), async err => {
  console.error('speech model failed to load:', err)
  // Say why: is the model host reachable from here?
  const probe = await fetch('https://huggingface.co/Xenova/whisper-base.en/resolve/main/config.json').then(r => `HTTP ${r.status}`, e => `network error ${(e as Error).message}`)
  console.error(`model host check: ${probe}`)
})

// Binance refuses some regions (HTTP 451); say so at start rather than on the first card.
fetch(`${base ?? 'https://demo-fapi.binance.com'}/fapi/v1/ping`).then(r => console.log(`binance reachable: HTTP ${r.status}`), e => console.error(`binance unreachable: ${e.message}`))

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, info => console.log(`server listening on ${info.port}`))
