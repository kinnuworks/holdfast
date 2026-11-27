// Break test: do Holdfast's stops still work when nothing of ours is running?
//   1. Opens an ETH long and a BTC short on the Binance USDⓈ-M demo account (demo money).
//   2. Starts the Holdfast server and arms a plan through its API with a tight cap, so each
//      stop sits about 0.25% from the mark price.
//   3. Stops the server. From here nothing of ours can place, move or cancel an order.
//   4. Watches the exchange read-only until one stop fires on its own, then records the fill.
// Writes evidence/results/break-test.json. Usage: node evidence/break-test.mjs [minutes, default 30]
import { spawn } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const WAIT_MIN = Number(process.argv[2] ?? 30)
const env = Object.fromEntries(readFileSync('server/.env.local', 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const key = env.BINANCE_FUTURES_TESTNET_API_KEY, secret = env.BINANCE_FUTURES_TESTNET_SECRET
if (!key || !secret) { console.error('break-test: no Binance demo key in server/.env.local'); process.exit(1) }
const EX = 'https://demo-fapi.binance.com'
const log = (...a) => console.log(new Date().toISOString(), ...a)

async function ex(method, path, params = {}) {
  const q = new URLSearchParams({ ...params, recvWindow: '5000', timestamp: String(Date.now()) }).toString()
  const r = await fetch(`${EX}${path}?${q}&signature=${createHmac('sha256', secret).update(q).digest('hex')}`, { method, headers: { 'X-MBX-APIKEY': key } })
  const body = await r.json()
  if (!r.ok) throw new Error(`${path}: ${body.code} ${body.msg}`)
  return body
}

async function setup(symbol, side, qty) {
  try { await ex('POST', '/fapi/v1/marginType', { symbol, marginType: 'ISOLATED' }) } catch (e) { if (!/-4046|-4047/.test(e.message)) throw e }
  await ex('POST', '/fapi/v1/leverage', { symbol, leverage: '20' })
  return ex('POST', '/fapi/v1/order', { symbol, side, type: 'MARKET', quantity: qty, newOrderRespType: 'RESULT' })
}

const record = { started: new Date().toISOString(), steps: [] }
const step = (what, data) => { record.steps.push({ at: new Date().toISOString(), what, ...data }); log(what, JSON.stringify(data)) }

// 1. Positions, starting clean of earlier Holdfast stops.
for (const a of (await ex('GET', '/fapi/v1/openAlgoOrders')).filter(a => String(a.clientAlgoId).startsWith('hf-'))) {
  await ex('DELETE', '/fapi/v1/algoOrder', { algoId: String(a.algoId) })
}
const open = (await ex('GET', '/fapi/v3/positionRisk')).filter(p => Number(p.positionAmt) !== 0)
if (!open.some(p => p.symbol === 'ETHUSDT')) step('opened', { order: (await setup('ETHUSDT', 'BUY', '1.000')).orderId, symbol: 'ETHUSDT', side: 'long' })
if (!open.some(p => p.symbol === 'BTCUSDT')) step('opened', { order: (await setup('BTCUSDT', 'SELL', '0.030')).orderId, symbol: 'BTCUSDT', side: 'short' })

// 2. Our server, armed through its own API.
const PORT = 8797, token = randomBytes(12).toString('hex')
const server = spawn('node', ['dist/index.js'], { cwd: 'server', env: { ...process.env, ...env, PORT: String(PORT), HOLDFAST_TOKEN: token }, stdio: 'ignore', detached: true })
const api = async (path, init = {}) => {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/hf${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
  const b = await r.json()
  if (!r.ok) throw new Error(`${path}: ${b.error}`)
  return b
}
for (let i = 0; i < 40; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break } catch {} await sleep(250) }
const state = await api('/state')
// The smallest cap that clears the 0.2% minimum distance on every position, plus a little.
const cap = Math.ceil(state.positions.reduce((a, p) => a + 0.0021 * p.mark * p.qty, 0))
const { planId, plan } = await api('/plan', { method: 'POST', body: JSON.stringify({ cap }) })
if (!planId) throw new Error(`plan refused: ${plan.reason}`)
const armed = await api('/arm', { method: 'POST', body: JSON.stringify({ planId }) })
step('armed through the Holdfast API', { cap, stops: armed.placed.map(p => ({ symbol: p.symbol, algoId: p.algoId, trigger: p.triggerPrice })) })

// 3. Nothing of ours runs from here.
process.kill(-server.pid, 'SIGTERM')
await sleep(1000)
const alive = await fetch(`http://127.0.0.1:${PORT}/api/health`).then(() => true, () => false)
step('server stopped', { stillAnswering: alive })
if (alive) throw new Error('the server is still answering; the test would not prove anything')

// 4. Watch the exchange, read-only.
const ids = armed.placed.map(p => p.algoId)
const end = Date.now() + WAIT_MIN * 60_000
let fired = null
while (Date.now() < end && !fired) {
  await sleep(10_000)
  for (const algoId of ids) {
    try {
      const o = await ex('GET', '/fapi/v1/algoOrder', { algoId: String(algoId) })
      if (o.algoStatus !== 'NEW') { fired = o; break }
    } catch (e) { log(`watch: ${e.message} (retrying)`) } // a dropped poll is not a result
  }
}
if (!fired) {
  step('no stop fired in time', { minutes: WAIT_MIN, ids })
} else {
  const trades = fired.actualOrderId ? await ex('GET', '/fapi/v1/userTrades', { symbol: fired.symbol, orderId: String(fired.actualOrderId) }) : []
  step('stop fired with nothing of ours running', {
    symbol: fired.symbol, algoId: fired.algoId, algoStatus: fired.algoStatus, trigger: fired.triggerPrice,
    exchangeOrderId: fired.actualOrderId, filledQty: fired.actualQty, fillPrice: fired.actualPrice,
    trades: trades.map(t => ({ id: t.id, price: t.price, qty: t.qty, time: new Date(t.time).toISOString() })),
  })
}
record.result = fired ? 'PASS: a Holdfast stop filled on the exchange while our app and server were stopped' : 'NO RESULT YET: no stop reached its trigger in the window'
mkdirSync('evidence/results', { recursive: true })
writeFileSync('evidence/results/break-test.json', JSON.stringify(record, null, 1))
log(record.result)
