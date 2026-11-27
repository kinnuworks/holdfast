import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { initial, reduce, view, type AppState } from './core/app'
import { validate, type Input } from './core/screen'
import { BridgeRenderer } from './render/bridge'
import { WebRenderer } from './render/web'

const BRIDGE_WAIT_MS = 2500

async function findBridge() {
  const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), BRIDGE_WAIT_MS))
  return Promise.race([waitForEvenAppBridge(), timeout])
}

let state: AppState = initial

function screenFor(s: AppState) {
  const screen = view(s)
  const errs = validate(screen)
  if (errs.length) throw new Error(`invalid screen: ${errs.join('; ')}`)
  return screen
}

const bridge = await findBridge()
const root = document.getElementById('app')!

if (bridge) {
  root.textContent = 'Running on the glasses. Check the display.'
  const out = new BridgeRenderer(bridge)
  await out.render(screenFor(state))
  const stop = out.onInput((input: Input) => {
    console.log(`INPUT ${input.kind} ${input.source}`)
    if (input.kind === 'double') { out.exit(); return }
    state = reduce(state, input)
    out.render(screenFor(state))
  }, () => stop())
  console.log('APP_READY bridge')
} else {
  const out = new WebRenderer(root)
  out.setInputHandler(input => {
    console.log(`INPUT ${input.kind} ${input.source}`)
    state = reduce(state, input)
    out.render(screenFor(state))
  })
  out.render(screenFor(state))
  console.log('APP_READY web')
}
