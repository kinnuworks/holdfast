import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { Api } from './core/api'
import { Controller, type Store } from './core/controller'
import { validate, type Input, type Screen } from './core/screen'
import { BridgeRenderer } from './render/bridge'
import { BridgeMic, bridgeStore, webStore } from './render/mic'
import { WebRenderer } from './render/web'

const BRIDGE_WAIT_MS = 2500
const WATCH_EVERY_MS = 30_000

const after = <T>(ms: number, value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), ms))

/** The SDK hands out a bridge object even in a plain browser, so only count it if the host answers. */
async function findBridge() {
  if (new URLSearchParams(location.search).has('preview')) return null
  const bridge = await Promise.race([waitForEvenAppBridge(), after(BRIDGE_WAIT_MS, null)])
  if (!bridge) return null
  const answered = await Promise.race([bridge.getDeviceInfo().then(() => true, () => false), after(1500, false)])
  return answered ? bridge : null
}

function checked(s: Screen) {
  const errs = validate(s)
  if (errs.length) throw new Error(`invalid screen: ${errs.join('; ')}`)
  return s
}

/** The server is the page's own origin unless ?server= says otherwise; the pairing token comes from ?token= once. */
async function config(store: Store) {
  const q = new URLSearchParams(location.search)
  const server = q.get('server') ?? (await store.get('hf-server')) ?? location.origin
  const token = q.get('token') ?? (await store.get('hf-token'))
  if (q.get('server')) await store.set('hf-server', server)
  if (q.get('token')) await store.set('hf-token', q.get('token')!)
  // The pairing link can carry the user's usual cap, so one tap protects without speaking.
  const cap = Number(q.get('cap'))
  if (cap > 0 && !(await store.get('hf-last-cap'))) await store.set('hf-last-cap', String(cap))
  return { server, token }
}

const bridge = await findBridge()
const root = document.getElementById('app')!

if (bridge) {
  root.textContent = 'Holdfast is running on the glasses.'
  const out = new BridgeRenderer(bridge)
  const store = bridgeStore(bridge)
  const { server, token } = await config(store)
  const ctl = new Controller(new Api(server, token ?? ''), s => { out.render(checked(s)) }, { mic: new BridgeMic(bridge), store })
  const stop = out.onInput((input: Input) => {
    console.log(`INPUT ${input.kind} ${input.source}`)
    if (input.kind === 'double') { out.exit(); return }
    void ctl.onInput(input)
  }, () => stop())
  await ctl.start()
  setInterval(() => void ctl.tick(), WATCH_EVERY_MS)
  console.log('APP_READY bridge')
} else {
  const out = new WebRenderer(root)
  const { server, token } = await config(webStore)
  const typed = async () => window.prompt('Say your plan (typed in this browser preview), e.g. "cap my loss at three hundred"')
  const ctl = new Controller(new Api(server, token ?? ''), s => out.render(checked(s)), { typed, store: webStore })
  out.setInputHandler(input => {
    console.log(`INPUT ${input.kind} ${input.source}`)
    void ctl.onInput(input)
  })
  await ctl.start()
  setInterval(() => void ctl.tick(), WATCH_EVERY_MS)
  console.log('APP_READY web')
}
