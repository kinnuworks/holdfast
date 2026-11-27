import type { Input, Screen } from './screen'

// Placeholder state machine until the idea is picked: one card that counts taps.
export type AppState = { taps: number; last: string }

export const initial: AppState = { taps: 0, last: 'none' }

export function reduce(state: AppState, input: Input): AppState {
  if (input.kind === 'tap') return { taps: state.taps + 1, last: `tap (${input.source})` }
  return { ...state, last: `${input.kind} (${input.source})` }
}

export function view(state: AppState): Screen {
  return {
    boxes: [
      { id: 1, name: 'main', x: 0, y: 0, w: 576, h: 288, capture: true,
        text: `Ready\nTaps: ${state.taps}\nLast input: ${state.last}\nDouble tap to exit.` },
    ],
  }
}
