import type { Box, Input, Screen } from './screen'

// Prototype card flow for the away plan (illustrative numbers until the exchange is wired).
// Tap moves forward; swipe up goes back.
export type AppState = { step: number }
export const initial: AppState = { step: 0 }

type Card = { head: string; body: string; foot: string }
const CARDS: Card[] = [
  { head: 'IN 5 MIN  14:00  Dana Reyes',
    body: 'ETH long 2.0  20x  NO STOP\n  liq 3,412  mark 3,640\nBTC long 0.10  10x  stop 91,200',
    foot: 'Hold ring and say your plan' },
  { head: 'LISTENING',
    body: '"cap my loss at three hundred"',
    foot: 'Release to read it back' },
  { head: 'YOUR PLAN  max loss $300',
    body: 'ETH  stop 3,541 on mark  -$198\nBTC  keep stop 91,200   -$102\nboth reduce-only',
    foot: 'Tap: put on exchange   Swipe: change' },
  { head: 'ON BINANCE  14:00-15:00',
    body: '2 stops resting on the exchange\nThey work if the glasses die.\nQuiet unless liquidation < 10 min',
    foot: 'Double tap to leave' },
  { head: 'ETH  LIQ IN ~8 MIN at this pace',
    body: 'mark 3,566  stop 3,541 resting\nloss so far -$148 of $300',
    foot: 'Tap: close half now   Swipe: let stop work' },
  { head: 'WHILE AWAY  14:00-15:02',
    body: 'ETH stop filled 3,541  -$191\nBTC open +$64, stop resting\nloss used $191 of $300',
    foot: 'Tap: cancel BTC stop   Swipe: keep' },
]

export function reduce(state: AppState, input: Input): AppState {
  if (input.kind === 'tap') return { step: Math.min(state.step + 1, CARDS.length - 1) }
  if (input.kind === 'up') return { step: Math.max(state.step - 1, 0) }
  return state
}

export function view(state: AppState): Screen {
  const c = CARDS[state.step]
  const boxes: Box[] = [
    { id: 1, name: 'head', x: 0, y: 0, w: 576, h: 48, text: c.head, capture: true },
    { id: 2, name: 'body', x: 0, y: 52, w: 576, h: 176, text: c.body, brightness: 3 },
    { id: 3, name: 'foot', x: 0, y: 236, w: 576, h: 52, text: c.foot, brightness: 2 },
  ]
  return { boxes }
}
