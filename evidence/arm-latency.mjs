// How long from "use my cap" to stops resting on Binance, on the live server and the demo account.
// Each round: remove Holdfast's earlier stops, then time POST /plan (the read-back) and POST /arm
// (the stops placed and read back from the exchange). Usage:
//   HOLDFAST_URL=https://... HOLDFAST_TOKEN=... node evidence/arm-latency.mjs [rounds]
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.env.HOLDFAST_URL, TOKEN = process.env.HOLDFAST_TOKEN, ROUNDS = Number(process.argv[2] ?? 10)
if (!URL || !TOKEN) { console.error('set HOLDFAST_URL and HOLDFAST_TOKEN'); process.exit(1) }
const call = async (path, body) => {
  const t0 = performance.now()
  const r = await fetch(`${URL}/api/hf${path}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await r.json()
  if (!r.ok) throw new Error(`${path}: ${json.error}`)
  return { ms: performance.now() - t0, json }
}
const rounds = []
for (let i = 0; i < ROUNDS; i++) {
  const reset = spawnSync('node', ['scripts/demo-reset.mjs'], { encoding: 'utf8' })
  if (reset.status !== 0) throw new Error(reset.stderr)
  await new Promise(r => setTimeout(r, 2500)) // let the server's 2-second position cache expire
  const plan = await call('/plan', { cap: 100 })
  if (!plan.json.planId) throw new Error(`no plan: ${JSON.stringify(plan.json.plan)}`)
  const arm = await call('/arm', { planId: plan.json.planId })
  rounds.push({ planMs: Math.round(plan.ms), armMs: Math.round(arm.ms), stops: arm.json.placed.map(p => p.algoId) })
  console.log(JSON.stringify(rounds.at(-1)))
}
const med = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const summary = { rounds: rounds.length, medianPlanMs: med(rounds.map(r => r.planMs)), medianArmMs: med(rounds.map(r => r.armMs)), maxArmMs: Math.max(...rounds.map(r => r.armMs)), stopsPlaced: rounds.reduce((n, r) => n + r.stops.length, 0) }
mkdirSync('evidence/results', { recursive: true })
writeFileSync('evidence/results/arm-latency.json', JSON.stringify({ when: new Date().toISOString(), summary, rounds }, null, 1))
console.log(JSON.stringify(summary))
