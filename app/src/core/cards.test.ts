import { describe, expect, it } from 'vitest'
import { render, type View } from './cards'
import { validate } from './screen'

const now = new Date('2026-11-30T08:25:00Z')
const views: View[] = [
  { kind: 'loading' },
  { kind: 'error', message: 'no exchange key on the server' },
  {
    kind: 'idle', now, lastCap: null,
    meeting: { title: 'Dana Reyes', start: '2026-11-30T08:30:00Z', end: '2026-11-30T09:30:00Z' },
    positions: [
      { symbol: 'ETHUSDT', side: 1, qty: 2, mark: 3640, liq: 3412, tickSize: 0.01 },
      { symbol: 'BTCUSDT', side: 1, qty: 0.1, mark: 92220, liq: 83500, tickSize: 0.1, existingStop: 91200 },
    ],
  },
  { kind: 'listening' },
  {
    kind: 'readback',
    plan: { ok: true, cap: 300, totalLoss: 300, lines: [
      { symbol: 'ETHUSDT', side: 1, action: 'place', stop: 3541, lossAtStop: 198 },
      { symbol: 'BTCUSDT', side: 1, action: 'keep', stop: 91200, lossAtStop: 102 },
    ] },
  },
  { kind: 'armed', placed: [{ algoId: 123, symbol: 'ETHUSDT', triggerPrice: '3541.00' }], kept: ['BTCUSDT'], until: new Date('2026-11-30T09:30:00Z') },
  { kind: 'warning', warning: { symbol: 'ETHUSDT', side: 1, minutes: 8, distance: 0.02 } },
]

describe('cards', () => {
  it.each(views.map(v => [v.kind, v] as const))('%s fits the display', (_k, v) => {
    expect(validate(render(v))).toEqual([])
  })
  it('counts minutes to the meeting and flags the unprotected position', () => {
    const s = render(views[2])
    expect(s.boxes[0].text).toBe('IN 5 MIN  Dana Reyes')
    expect(s.boxes[1].text).toContain('ETH long 2  NO STOP')
    expect(s.boxes[1].text).toContain('BTC long 0.1  stop 91,200')
  })
  it('keeps every screen within a glance (under 300 characters)', () => {
    for (const v of views) expect(render(v).boxes.map(b => b.text).join('').length).toBeLessThan(300)
  })
})
