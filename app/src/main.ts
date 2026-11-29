import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { Api } from './core/api'
import { render } from './core/cards'
import { Controller, type Store } from './core/controller'
import { FIXTURES } from './core/fixtures'
import { validate, type Input, type Screen } from './core/screen'
import { BridgeRenderer } from './render/bridge'
import { BridgeMic, bridgeStore, webStore } from './render/mic'
import { WebRenderer } from './render/web'
import { WebMic } from './render/webmic'

const BRIDGE_WAIT_MS = 2500
const WATCH_EVERY_MS = 30_000

const after = <T>(ms: number, value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), ms))

/** The Even app and the simulator both host the page in a Flutter web view, which injects these
 *  objects; a plain browser has neither, so it gets the preview. The SDK's own bridge object exists everywhere. */
const inEvenHost = () => 'flutter_inappwebview' in window || 'flutterBridge' in window

async function findBridge() {
  if (new URLSearchParams(location.search).has('preview')) return null
  for (let i = 0; i < 3 && !inEvenHost(); i++) await after(100, null) // the host injects at document start; allow a moment
  if (!inEvenHost()) return null
  return Promise.race([waitForEvenAppBridge(), after(BRIDGE_WAIT_MS, null)])
}

function checked(s: Screen) {
  const errs = validate(s)
  if (errs.length) throw new Error(`invalid screen: ${errs.join('; ')}`)
  return s
}

/** The server is the page's own origin unless ?server= says otherwise; the pairing token comes from ?token= once. */
// A packaged build (.ehpk) isn't served from our server, so it falls back to the live one.
const HOME = location.protocol.startsWith('http') ? location.origin : (import.meta.env.VITE_HOLDFAST_SERVER ?? 'https://holdfast-production-2a619835.up.railway.app')

async function config(store: Store) {
  const q = new URLSearchParams(location.search)
  // A pairing link sets the server and the token together, so a link can never send a saved token
  // to some other server. Without a token in the link, the saved pair (or this page's own origin) is used.
  if (q.get('token')) {
    await store.set('hf-token', q.get('token')!)
    await store.set('hf-server', q.get('server') ?? HOME)
  }
  if (!q.get('token') && !(await store.get('hf-token'))) {
    const demo = await fetch(`${HOME}/api/demo-pair`).then(r => (r.ok ? r.json() as Promise<{ token: string; cap: number }> : null), () => null)
    if (demo) {
      await store.set('hf-token', demo.token)
      await store.set('hf-server', HOME)
      if (!(await store.get('hf-last-cap'))) await store.set('hf-last-cap', String(demo.cap))
    }
  }
  const server = (await store.get('hf-server')) ?? HOME
  const token = await store.get('hf-token')
  // The pairing link can carry the user's usual cap, so one tap protects without speaking.
  const cap = Number(q.get('cap'))
  if (cap > 0 && cap <= 10_000_000 && !(await store.get('hf-last-cap'))) await store.set('hf-last-cap', String(cap))
  // Keep the token out of the address bar and history once it's stored.
  if (q.get('token')) history.replaceState(null, '', location.pathname)
  return { server, token }
}

const bridge = await findBridge()
const root = document.getElementById('app')!

const previewState = new URLSearchParams(location.search).get('state')

if (bridge && previewState) {
  // Design and QA only: one card with illustrative data on the simulator, never the live account.
  root.textContent = `Card preview: ${previewState}`
  const view = FIXTURES[previewState]
  await new BridgeRenderer(bridge).render(checked(view ? render(view) : render({ kind: 'error', message: `no such state "${previewState}"` })))
  console.log('APP_READY state')
} else if (bridge) {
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
} else if (new URLSearchParams(location.search).has('state')) {
  // Design and QA only: one screen with illustrative data, never the live account.
  const out = new WebRenderer(root)
  const kind = new URLSearchParams(location.search).get('state') ?? ''
  // The design checks ask for empty and result by those names.
  const view = FIXTURES[({ empty: 'idle-flat', result: 'armed' } as Record<string, string>)[kind] ?? kind]
  out.render(checked(view ? render(view) : render({ kind: 'error', message: `no such state "${kind}". Try: ${Object.keys(FIXTURES).join(', ')}` })))
  out.setNote(`State preview with illustrative data: ${kind}. States: ${Object.keys(FIXTURES).join(', ')}`)
  console.log('APP_READY state')
} else {
  const out = new WebRenderer(root)
  out.render(checked(render({ kind: 'loading' }))) // never a blank lens while the first read is in flight
  const { server, token } = await config(webStore)
  const typed = async () => window.prompt('No microphone here, so type what you would say, e.g. "cap my loss at one hundred"')
  const api = new Api(server, token ?? '')
  const ctl = new Controller(api, s => out.render(checked(s)), { typed, store: webStore, ...(WebMic.available() ? { mic: new WebMic() } : {}) })
  out.setInputHandler(input => {
    console.log(`INPUT ${input.kind} ${input.source}`)
    void ctl.onInput(input)
  })
  // The card goes up straight away; on the public demo account the old stops are cleared alongside,
  // and the card is read again if any were, so every visit still starts from an unprotected position.
  const started = ctl.start()
  const demo = await api.config().then(c => c.demo, () => false)
  if (demo) {
    out.setNote('Live on our Binance demo account (demo money): the stops you place are real orders on Binance\'s demo exchange. The meeting comes from a sample calendar.')
    const removed = await api.resetDemo().then(r => r.removed, e => { console.error('demo reset failed', e); return 0 })
    await started
    if (removed > 0 && ctl.view.kind === 'idle') await ctl.refresh()
  }
  await started
  setInterval(() => void ctl.tick(), WATCH_EVERY_MS)
  console.log('APP_READY web')
}
