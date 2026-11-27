// Illustrative data for every screen, reachable in the browser preview with ?state=<kind>.
// Used only to design and check the cards; the live preview always shows the real demo account.
import type { View } from './cards'

const now = new Date()
const at = (min: number) => new Date(now.getTime() + min * 60_000)
const eth = { symbol: 'ETHUSDT', side: 1 as const, qty: 2, mark: 3640, liq: 3412, tickSize: 0.01, pnl: -84.2 }
const btc = { symbol: 'BTCUSDT', side: -1 as const, qty: 0.05, mark: 92220, liq: 98400, tickSize: 0.1, existingStop: 94100, pnl: 31.5 }

export const FIXTURES: Record<string, View> = {
  loading: { kind: 'loading' },
  error: { kind: 'error', message: 'no exchange key on the server (BINANCE_FUTURES_TESTNET_API_KEY)' },
  idle: { kind: 'idle', now, lastCap: 300, meeting: { title: 'Dana Reyes', start: at(5).toISOString(), end: at(65).toISOString() }, positions: [eth, btc] },
  'idle-first-time': { kind: 'idle', now, lastCap: null, meeting: { title: 'Dana Reyes', start: at(5).toISOString(), end: at(65).toISOString() }, positions: [eth, btc] },
  'idle-no-meeting': { kind: 'idle', now, lastCap: 300, meeting: null, positions: [eth] },
  'idle-flat': { kind: 'idle', now, lastCap: 300, meeting: null, positions: [] },
  listening: { kind: 'listening' },
  thinking: { kind: 'thinking', heard: 'cap my loss at three hundred' },
  readback: { kind: 'readback', plan: { ok: true, cap: 300, totalLoss: 294.5, lines: [
    { symbol: 'ETHUSDT', side: 1, action: 'place', stop: 3545.25, lossAtStop: 189.5 },
    { symbol: 'BTCUSDT', side: -1, action: 'keep', stop: 94100, lossAtStop: 94 },
  ] } },
  'readback-near-liquidation': { kind: 'readback', plan: { ok: true, cap: 300, totalLoss: 157, lines: [
    { symbol: 'ETHUSDT', side: 1, action: 'place', stop: 3423, lossAtStop: 74, nearLiquidation: true },
    { symbol: 'BTCUSDT', side: -1, action: 'place', stop: 98100, lossAtStop: 83, nearLiquidation: true },
  ] } },
  rejected: { kind: 'rejected', reason: 'Your existing stops already risk $350, more than the $300 cap.' },
  armed: { kind: 'armed', placed: [{ algoId: 1000000305360526, symbol: 'ETHUSDT', triggerPrice: '3545.25' }], kept: ['BTCUSDT'], until: at(65) },
  warning: { kind: 'warning', warning: { symbol: 'ETHUSDT', side: 1, minutes: 8, distance: 0.021 } },
  'warning-close': { kind: 'warning', warning: { symbol: 'ETHUSDT', side: 1, minutes: null, distance: 0.008 } },
  'alert-set': { kind: 'alertSet', alert: { id: 'al1', symbol: 'ETHUSDT', direction: 'below', price: 3600, createdAt: 0 }, mark: 3640 },
  'alert-fired': { kind: 'alertFired', alert: { id: 'al1', symbol: 'ETHUSDT', direction: 'below', price: 3600, createdAt: 0, mark: 3598.4 }, holding: true },
  closed: { kind: 'closed', symbol: 'ETHUSDT', qty: '1.000', avgPrice: '3561.20', orderId: 16882899555 },
  recap: { kind: 'recap', from: at(-62), to: now, cap: 300, recap: { since: 0, realized: -191.4,
    fills: [{ symbol: 'ETHUSDT', side: 'SELL', qty: 2, price: 3545.25, realizedPnl: -191.4, time: 1 }], positions: [btc] } },
}
