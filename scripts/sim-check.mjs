// Walks Holdfast's demo path in the official Even Hub simulator through its automation API,
// against the real Binance USDⓈ-M demo account:
//   meeting card -> tap (the usual cap from the pairing link) -> read-back -> tap -> stops on Binance.
// It boots the server with the keys from server/.env.local, opens the simulator on the
// pairing link, saves every glasses frame to .kit/shots/walk-*.png and exits non-zero on any
// failure. Without the exchange key it fails and says so: the demo path needs the real API.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const PORT = Number(process.env.SIM_APP_PORT ?? 8799)
const AUTO = Number(process.env.SIM_AUTOMATION_PORT ?? 9898)
const BASE = `http://127.0.0.1:${AUTO}`
const SHOTS = '.kit/shots'
mkdirSync(SHOTS, { recursive: true })

function envFile(path) {
  if (!existsSync(path)) return {}
  return Object.fromEntries(readFileSync(path, 'utf8').split('\n').filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
}

const procs = []
function start(cmd, args, opts = {}) {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true, ...opts })
  p.stdout.on('data', d => process.env.SIM_VERBOSE && process.stdout.write(d))
  p.stderr.on('data', d => process.env.SIM_VERBOSE && process.stderr.write(d))
  procs.push(p)
  return p
}
// Kill each whole process group: the simulator wrapper starts a native child that outlives it.
function stopAll() { for (const p of procs) { try { process.kill(-p.pid, 'SIGTERM') } catch {} } }
process.on('exit', stopAll)
function fail(msg) { console.error(`sim-check FAILED: ${msg}`); stopAll(); process.exit(1) }

async function until(what, fn, ms = 20000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v } catch (e) { last = e }
    await sleep(250)
  }
  throw new Error(`timed out waiting for ${what}${last ? `: ${last.message}` : ''}`)
}

let lastId = -1
async function consoleSince() {
  const r = await fetch(`${BASE}/api/console${lastId >= 0 ? `?since_id=${lastId}` : ''}`)
  const { entries } = await r.json()
  for (const e of entries) {
    lastId = Math.max(lastId, e.id)
    if (e.level === 'error' || e.message.startsWith('[uncaught]') || e.message.startsWith('[unhandledrejection]')) fail(`app error: ${e.message}`)
  }
  return entries
}
const untilConsole = (text, ms) => until(`console "${text}"`, async () => (await consoleSince()).some(e => e.message.includes(text)), ms)

let frame = 0
for (const f of (await import('node:fs')).readdirSync(SHOTS)) if (/^walk-\d+/.test(f)) (await import('node:fs')).unlinkSync(`${SHOTS}/${f}`)
async function glasses() {
  const r = await fetch(`${BASE}/api/screenshot/glasses`)
  if (!r.ok) throw new Error(`screenshot ${r.status}`)
  return Buffer.from(await r.arrayBuffer())
}
async function shot(name) {
  const buf = await glasses()
  writeFileSync(`${SHOTS}/walk-${String(frame++).padStart(2, '0')}-${name}.png`, buf)
  return buf
}
async function tapAndWait(name) {
  const before = await glasses()
  const r = await fetch(`${BASE}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'click' }) })
  if (!(await r.json()).ok) fail('the simulator refused the tap')
  await until(`${name} to show`, async () => { await consoleSince(); return !(await glasses()).equals(before) }, 15000)
  await sleep(600) // let the remaining boxes land
  return shot(name)
}
async function api(path, token, init = {}) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/hf${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } })
  return { status: r.status, body: await r.json() }
}

try {
  const env = { ...envFile('server/.env.local'), ...process.env }
  if (!env.BINANCE_FUTURES_TESTNET_API_KEY || !env.BINANCE_FUTURES_TESTNET_SECRET) {
    fail('no Binance demo key in server/.env.local (BINANCE_FUTURES_TESTNET_API_KEY / _SECRET): the demo path needs the real exchange')
  }
  // A simulator left over from an earlier run would answer on our port and show a stale app.
  const stale = await fetch(`${BASE}/api/ping`).then(() => true, () => false)
  if (stale) fail(`another simulator is already listening on ${AUTO}; close it first`)
  // Start from a known state: remove the stops earlier runs placed (client ids "hf-"), so this walk
  // always places real stops instead of finding them already there.
  const reset = spawnSync('node', ['scripts/demo-reset.mjs'], { encoding: 'utf8' })
  if (reset.status !== 0) fail(`demo reset failed: ${reset.stderr || reset.stdout}`)
  const token = randomBytes(12).toString('hex')
  start('node', ['dist/index.js'], { cwd: 'server', env: { ...env, PORT: String(PORT), HOLDFAST_TOKEN: token } })
  await until('server', async () => (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok)

  // The demo account must hold at least one open position for the card to mean anything.
  const state = await api('/state', token)
  if (state.status !== 200) fail(`server /state: ${state.body.error}`)
  if (!state.body.positions.length) fail('the demo account has no open position: run scripts/demo-reset.mjs first')

  start('node_modules/.bin/evenhub-simulator', [`http://127.0.0.1:${PORT}/?token=${token}&cap=300`, '--automation-port', String(AUTO), '--no-glow'])
  await until('simulator automation API', async () => (await (await fetch(`${BASE}/api/ping`)).text()).includes('pong'), 30000)
  await untilConsole('APP_READY bridge', 30000)
  await sleep(800)
  await shot('meeting-card')
  await tapAndWait('read-back')
  await tapAndWait('on-exchange')
  const after = await api('/state', token)
  const unprotected = after.body.positions.filter(p => p.existingStop === undefined).map(p => p.symbol)
  const placedNow = state.body.positions.filter(p => p.existingStop === undefined).length
  if (placedNow === 0) fail('every position already had a stop before the walk, so nothing was placed')
  if (unprotected.length) fail(`after arming, these positions still have no stop on the exchange: ${unprotected.join(', ')}`)
  // The rough cut: the walk's frames as a clip (2 s each, green on black), for the README and the stranger test.
  const cut = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '0.5', '-pattern_type', 'glob', '-i', `${SHOTS}/walk-*.png`,
    '-filter_complex', 'color=black:s=576x288[bg];[bg][0:v]overlay=shortest=1,format=yuv420p', '-r', '10', `${SHOTS}/walk.mp4`], { stdio: 'inherit' })
  await new Promise(res => cut.on('close', res))
  console.log(`sim-check ok: card -> read-back -> stops resting on Binance demo for ${after.body.positions.length} position(s); frames in ${SHOTS}/walk-*.png`)
  stopAll()
  process.exit(0)
} catch (e) {
  fail(e.message)
}
