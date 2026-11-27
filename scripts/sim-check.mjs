// Walks the glasses app in the official Even Hub simulator through its automation API:
// boots the server (which serves app/dist), opens the simulator on it, waits for the
// app to report ready on the bridge, captures the glasses framebuffer, taps, and checks
// the display changed. Screenshots land in .kit/shots/. Exits non-zero on any failure.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const PORT = Number(process.env.SIM_APP_PORT ?? 8799)
const AUTO = Number(process.env.SIM_AUTOMATION_PORT ?? 9898)
const BASE = `http://127.0.0.1:${AUTO}`
const SHOTS = '.kit/shots'
mkdirSync(SHOTS, { recursive: true })

const procs = []
function start(cmd, args, opts = {}) {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts })
  p.stdout.on('data', d => process.env.SIM_VERBOSE && process.stdout.write(d))
  p.stderr.on('data', d => process.env.SIM_VERBOSE && process.stderr.write(d))
  procs.push(p)
  return p
}
function stopAll() { for (const p of procs) { try { p.kill('SIGTERM') } catch {} } }
process.on('exit', stopAll)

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
async function consoleHas(text) {
  const r = await fetch(`${BASE}/api/console${lastId >= 0 ? `?since_id=${lastId}` : ''}`)
  const { entries } = await r.json()
  for (const e of entries) {
    lastId = Math.max(lastId, e.id)
    if (e.level === 'error' || e.message.startsWith('[uncaught]') || e.message.startsWith('[unhandledrejection]')) {
      throw Object.assign(new Error(`app error: ${e.message}`), { fatal: true })
    }
    if (e.message.includes(text)) return true
  }
  return false
}

async function untilConsole(text, ms) {
  return until(`console "${text}"`, async () => {
    try { return await consoleHas(text) } catch (e) { if (e.fatal) { fail(e.message) } throw e }
  }, ms)
}

async function glasses(name) {
  const r = await fetch(`${BASE}/api/screenshot/glasses`)
  if (!r.ok) throw new Error(`screenshot ${r.status}`)
  const buf = Buffer.from(await r.arrayBuffer())
  writeFileSync(`${SHOTS}/${name}.png`, buf)
  return buf
}

async function input(action) {
  const r = await fetch(`${BASE}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
  const j = await r.json()
  if (!j.ok) throw new Error(`input ${action} refused`)
  await sleep(400)
}

function fail(msg) { console.error(`sim-check FAILED: ${msg}`); stopAll(); process.exit(1) }

try {
  start('node', ['dist/index.js'], { cwd: 'server', env: { ...process.env, PORT: String(PORT) } })
  await until('server', async () => (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok)
  start('node_modules/.bin/evenhub-simulator', [`http://127.0.0.1:${PORT}/`, '--automation-port', String(AUTO), '--no-glow'])
  await until('simulator automation API', async () => (await (await fetch(`${BASE}/api/ping`)).text()).includes('pong'), 30000)
  await untilConsole('APP_READY bridge', 30000)
  const before = await glasses('sim-ready')
  await input('click')
  await untilConsole('INPUT tap', 5000)
  // Each text box is a separate Bluetooth write, so wait for the frame to change (up to 4 s).
  let after = before
  const end = Date.now() + 4000
  while (Date.now() < end && before.equals(after)) { await sleep(250); after = await glasses('sim-after-tap') }
  if (before.equals(after)) fail('the glasses display did not change within 4 s of a tap')
  console.log(`sim-check ok: app ready on the bridge, tap changed the display; shots in ${SHOTS}/`)
  stopAll()
  process.exit(0)
} catch (e) {
  fail(e.message)
}
