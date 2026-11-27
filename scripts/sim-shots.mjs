// Steps through the card flow in the simulator and saves each glasses frame to .kit/shots/flow-N.png.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
const PORT = 8798, AUTO = 9897, BASE = `http://127.0.0.1:${AUTO}`, N = Number(process.argv[2] ?? 6)
mkdirSync('.kit/shots', { recursive: true })
const ps = [spawn('node', ['dist/index.js'], { cwd: 'server', env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore', detached: true })]
const stop = () => ps.forEach(p => { try { process.kill(-p.pid, 'SIGTERM') } catch {} })
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return } catch {} await sleep(300) } throw new Error('timeout') }
try {
  await until(async () => (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok)
  ps.push(spawn('node_modules/.bin/evenhub-simulator', [`http://127.0.0.1:${PORT}/`, '--automation-port', String(AUTO), '--no-glow'], { stdio: 'ignore', detached: true }))
  await until(async () => (await (await fetch(`${BASE}/api/console`)).json()).entries.some(e => e.message.includes('APP_READY')))
  for (let i = 0; i < N; i++) {
    await sleep(700)
    writeFileSync(`.kit/shots/flow-${i}.png`, Buffer.from(await (await fetch(`${BASE}/api/screenshot/glasses`)).arrayBuffer()))
    await fetch(`${BASE}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'click' }) })
  }
  console.log(`saved ${N} frames`)
} finally { stop() }
