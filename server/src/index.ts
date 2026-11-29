import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildApp } from './app.js'
import { BinanceFutures } from './exchange/binance.js'
import { Alerts } from './holdfast/alerts.js'
import { checkExchangeBase } from './holdfast/guard.js'
import { closedMarkCloses, loadFilters } from './holdfast/market.js'
import { Notifier } from './holdfast/notifier.js'
import { Bot } from './holdfast/bot.js'
import { fetchIcs, upcomingMeetings } from './holdfast/calendar.js'
import { Telegram } from './holdfast/telegram.js'
import { createHash } from 'node:crypto'
import { Session } from './holdfast/session.js'
import { transcribePcm, warmUp } from './whisper.js'

const token = process.env.HOLDFAST_TOKEN
if (token !== undefined && token.length < 16) throw new Error('HOLDFAST_TOKEN must be at least 16 characters')

const hasKey = !!(process.env.BINANCE_FUTURES_TESTNET_API_KEY && process.env.BINANCE_FUTURES_TESTNET_SECRET)
if (!hasKey) console.warn('No Binance demo key: /api/hf answers 503 until BINANCE_FUTURES_TESTNET_API_KEY and _SECRET are set')
const base = checkExchangeBase(process.env.BINANCE_FUTURES_BASE, process.env)
const exchange = hasKey ? new BinanceFutures({
  key: process.env.BINANCE_FUTURES_TESTNET_API_KEY!, secret: process.env.BINANCE_FUTURES_TESTNET_SECRET!, base,
}) : null
const session = exchange ? new Session(exchange, () => loadFilters(base)) : null
// Our host's clock can run ahead of Binance's, and Binance refuses any request stamped more than a second ahead (-1021).
// Measure the offset at start and every five minutes; a -1021 also triggers a resync and one resend.
if (exchange) {
  const sync = () => exchange.syncTime().then(ms => console.log(`binance clock offset ${ms} ms`), e => console.error(`binance clock sync: ${e.message}`))
  sync()
  setInterval(sync, 5 * 60_000).unref()
}

// Telegram is optional: with a bot token and the owner's chat id, warnings and the recap also go there.
const tgToken = process.env.TELEGRAM_BOT_TOKEN, chatId = process.env.TELEGRAM_CHAT_ID
const tg = tgToken && chatId && session ? new Telegram(tgToken) : null
const tgSecret = tgToken ? createHash('sha256').update(`holdfast-webhook:${tgToken}`).digest('hex').slice(0, 48) : ''
const alerts = new Alerts()
const demo = process.env.HOLDFAST_DEMO === '1'
const icsUrl = process.env.HOLDFAST_ICS_URL
const nextMeeting = async (from = Date.now()) => icsUrl ? upcomingMeetings(await fetchIcs(icsUrl), new Date(from))[0] ?? null : null
let notifier: Notifier | null = null
const bot = tg && session ? new Bot({
  tg, session, ownerChat: chatId!, demo, alerts, defaultCap: Number(process.env.HOLDFAST_DEMO_CAP ?? 100),
  meeting: () => nextMeeting(),
  closes: s => closedMarkCloses(s, 6, base),
  symbols: async () => new Set(Object.keys(await loadFilters(base))),
  // After stops are placed from Telegram, the recap follows the meeting they were placed for.
  onArmed: async a => {
    const next = await nextMeeting(Date.now() - 5 * 60_000)
    if (notifier && next && next.start.getTime() - Date.now() < 90 * 60_000) notifier.armedFor({ at: Date.now(), until: next.end.getTime(), symbols: a.symbols, cap: a.cap })
  },
}) : null
notifier = tg && session ? new Notifier(session, tg, chatId!, s => closedMarkCloses(s, 6, base), () => Date.now(), alerts, bot ?? undefined) : null

const app = buildApp({
  session,
  token,
  icsUrl,
  demo,
  closes: s => closedMarkCloses(s, 6, base),
  transcribe: transcribePcm,
  alerts,
  symbols: async () => new Set(Object.keys(await loadFilters(base))),
  ...(notifier ? { notifier } : {}),
}, tg && chatId ? { tg, chatId, secret: tgSecret, session, demo, ...(bot ? { bot } : {}) } : undefined)

if (tg && notifier && process.env.PUBLIC_URL) {
  tg.setWebhook(`${process.env.PUBLIC_URL}/tg/webhook`, tgSecret).then(() => console.log('telegram webhook set'), e => console.error(`telegram webhook: ${e.message}`))
  tg.setCommands([
    { command: 'status', description: 'Your next meeting and every position, with its stop' },
    { command: 'start', description: 'The card and how to say a cap or an alert' },
  ]).catch(e => console.error(`telegram commands: ${e.message}`))
  setInterval(() => { notifier.tick().catch(e => console.error(`telegram notifier: ${e.message}`)) }, 30_000)
}

// The built glasses app is served from the same origin for the browser preview. The folder is
// resolved from this file, never from the working directory, and dotfiles are never served.
const appDist = process.env.APP_DIST ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'app', 'dist')
app.use('/*', async (c, next) => {
  if (c.req.path.split('/').some(seg => seg.startsWith('.'))) return c.notFound()
  await next()
})
// Pages are always checked again, so a deploy reaches every visitor; hashed build files never change, so they cache.
app.use('/*', async (c, next) => {
  await next()
  if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/tg/')) return
  c.header('Cache-Control', c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
})
app.use('/*', serveStatic({ root: relative(process.cwd(), appDist) || '.' }))

// Load the speech model now so the first spoken plan doesn't wait for it.
warmUp().then(() => console.log('speech model ready'), err => console.error('speech model failed to load:', err))

// Binance refuses some regions (HTTP 451); say so at start rather than on the first card.
fetch(`${base}/fapi/v1/ping`).then(r => console.log(`binance reachable: HTTP ${r.status}`), e => console.error(`binance unreachable: ${e.message}`))

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, info => console.log(`server listening on ${info.port}`))
