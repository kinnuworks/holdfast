import { describe, expect, it } from 'vitest'
import { render, type View } from './cards'
import { validate } from './screen'
import { FIXTURES } from './fixtures'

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
  { kind: 'recap', from: new Date('2026-11-30T08:30:00Z'), to: new Date('2026-11-30T09:32:00Z'), cap: 300,
    recap: { since: 0, realized: -191.4, fills: [{ symbol: 'ETHUSDT', side: 'SELL', qty: 2, price: 3541, realizedPnl: -191.4, time: 1 }],
      positions: [{ symbol: 'BTCUSDT', side: 1, qty: 0.1, mark: 92220, liq: 83500, tickSize: 0.1, existingStop: 91200 }] } },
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

describe('recap card', () => {
  it('says what filled, what is still open and how much of the cap was used', () => {
    const body = render(views[views.length - 1]).boxes[1].text
    expect(body).toContain('ETH stop filled 3,541  -$191')
    expect(body).toContain('BTC still open, stop 91,200')
    expect(body).toContain('Loss used: $191 of your $300')
  })
})

describe('state previews', () => {
  it.each(Object.entries(FIXTURES))('%s fits the display', (_k, v) => {
    const sc = render(v)
    expect(validate(sc)).toEqual([])
    expect(sc.boxes.map(b => b.text).join('').length).toBeLessThan(300)
  })
})

describe('PnL on the card', () => {
  it('shows each position\'s open PnL and the total', () => {
    const body = render({ kind: 'idle', now, lastCap: 100, meeting: null, positions: [
      { symbol: 'ETHUSDT', side: 1, qty: 1, mark: 1670, liq: 1596, tickSize: 0.01, pnl: -12.4 },
      { symbol: 'BTCUSDT', side: -1, qty: 0.03, mark: 59900, liq: 62650, tickSize: 0.1, pnl: 3.1 },
    ] }).boxes[1].text
    expect(body).toContain('ETH long 1  -$12  NO STOP')
    expect(body).toContain('BTC short 0.03  +$3  NO STOP')
    expect(body).toContain('Open PnL -$9')
  })
})

describe('stops clamped at liquidation', () => {
  it('says a one-minute crash can still beat a stop this close (meeting back-test: 93 of 175 in the same minute)', () => {
    const body = render(FIXTURES['readback-near-liquidation']).boxes[1].text
    expect(body).toContain('Stops sit just inside liquidation (-$157).')
    expect(body).toContain('A one-minute crash can still beat them.')
    for (const line of body.split('\n')) expect(line.length).toBeLessThanOrEqual(45)
  })
})
