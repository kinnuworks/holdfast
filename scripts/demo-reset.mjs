// Puts the Binance USDⓈ-M demo account into the demo's starting state: cancels the stops
// Holdfast placed earlier (client ids starting "hf-") and, if the account is flat, opens a
// small ETHUSDT long at market so the meeting card has a position to protect.
// Demo money only: it refuses any base URL other than the demo host.
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(readFileSync('server/.env.local', 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const BASE = 'https://demo-fapi.binance.com'
const key = env.BINANCE_FUTURES_TESTNET_API_KEY, secret = env.BINANCE_FUTURES_TESTNET_SECRET
if (!key || !secret) { console.error('demo-reset: no Binance demo key in server/.env.local'); process.exit(1) }

async function call(method, path, params = {}) {
  const q = new URLSearchParams({ ...params, recvWindow: '5000', timestamp: String(Date.now()) }).toString()
  const sig = createHmac('sha256', secret).update(q).digest('hex')
  const r = await fetch(`${BASE}${path}?${q}&signature=${sig}`, { method, headers: { 'X-MBX-APIKEY': key } })
  const body = await r.json()
  if (!r.ok) throw new Error(`${path}: ${body.code} ${body.msg}`)
  return body
}

const algos = await call('GET', '/fapi/v1/openAlgoOrders')
for (const a of algos.filter(a => String(a.clientAlgoId).startsWith('hf-'))) {
  await call('DELETE', '/fapi/v1/algoOrder', { algoId: String(a.algoId) })
  console.log(`cancelled ${a.symbol} stop ${a.triggerPrice} (#${a.algoId})`)
}
const open = (await call('GET', '/fapi/v3/positionRisk')).filter(p => Number(p.positionAmt) !== 0)
if (!open.length) {
  // Isolated 20x, so the position has a liquidation price of its own for the card to show.
  try { await call('POST', '/fapi/v1/marginType', { symbol: 'ETHUSDT', marginType: 'ISOLATED' }) } catch (e) { if (!/-4046/.test(e.message)) throw e }
  await call('POST', '/fapi/v1/leverage', { symbol: 'ETHUSDT', leverage: '20' })
  const o = await call('POST', '/fapi/v1/order', { symbol: 'ETHUSDT', side: 'BUY', type: 'MARKET', quantity: '1.000', newOrderRespType: 'RESULT' })
  console.log(`opened ETHUSDT long ${o.executedQty} at ${o.avgPrice} (#${o.orderId})`)
} else {
  for (const p of open) console.log(`open: ${p.symbol} ${p.positionAmt} liq ${p.liquidationPrice}`)
}
