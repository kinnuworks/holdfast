// Shoots every glasses card from the official simulator with the illustrative ?state= data,
// so the card design can be checked at 576 x 288 without the server or an exchange key.
// Usage: node scripts/card-shots.mjs <base url serving app/dist> <out dir> [state ...]
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const [base = 'http://127.0.0.1:4391', out = 'design/cards', ...only] = process.argv.slice(2)
const AUTO = Number(process.env.CARD_AUTOMATION_PORT ?? 9911)
const STATES = only.length ? only : ['loading', 'error', 'idle', 'idle-first-time', 'idle-no-meeting', 'idle-flat', 'listening', 'thinking',
  'readback', 'readback-near-liquidation', 'rejected', 'armed', 'warning', 'warning-close', 'closed', 'recap']
mkdirSync(out, { recursive: true })
const api = path => fetch(`http://127.0.0.1:${AUTO}${path}`)
for (const state of STATES) {
  const sim = spawn('node_modules/.bin/evenhub-simulator', [`${base}/?state=${state}`, '--automation-port', String(AUTO), '--no-glow'], { stdio: 'ignore', detached: true })
  try {
    const end = Date.now() + 30000
    let ready = false
    while (!ready && Date.now() < end) {
      try { ready = (await (await api('/api/console')).json()).entries.some(e => e.message.includes('APP_READY')) } catch {}
      if (!ready) await sleep(250)
    }
    if (!ready) throw new Error(`${state}: the simulator never reported APP_READY`)
    await sleep(900)
    writeFileSync(`${out}/${state}.png`, Buffer.from(await (await api('/api/screenshot/glasses')).arrayBuffer()))
    console.log(`saved ${out}/${state}.png`)
  } finally {
    try { process.kill(-sim.pid, 'SIGTERM') } catch {}
    await sleep(600)
  }
}
