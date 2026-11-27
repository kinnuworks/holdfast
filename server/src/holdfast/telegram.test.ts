import { describe, expect, it } from 'vitest'
import { buildApp } from '../app'
import { Notifier } from './notifier'
import type { Session } from './session'
import { recapText, Telegram, warningText } from './telegram'

/** A stand-in for api.telegram.org that records every call. */
function fakeTelegramApi() {
  const calls: { method: string; body: Record<string, unknown> }[] = []
  const fetchFn = (async (url: string, init: { body: string }) => {
    const method = url.split('/').pop()!
    calls.push({ method, body: JSON.parse(init.body) })
    return { json: async () => ({ ok: true, result: { message_id: 7 } }), status: 200 }
  }) as unknown as typeof fetch
  return { tg: new Telegram('123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ', fetchFn), calls }
}

const position = { symbol: 'ETHUSDT', side: 1 as const, qty: 2, mark: 3500, liq: 3412, tickSize: 0.01 }

describe('telegram texts', () => {
  it('says the warning plainly', () => {
    expect(warningText({ symbol: 'ETHUSDT', side: 1, minutes: 7, distance: 0.03 })).toBe('Holdfast: ETH long would reach liquidation in about 7 min at this pace. Your stop is still resting on Binance.')
  })
  it('sums the recap against the cap', () => {
    expect(recapText({ fills: [{ symbol: 'ETHUSDT', price: 3541, realizedPnl: -191.4 }], realized: -191.4 }, 300)).toContain('Loss used: $191 of your $300.')
  })
  it('refuses something that is not a bot token', () => {
    expect(() => new Telegram('nope')).toThrow(/bot token/)
  })
})

describe('telegram webhook', () => {
  const setup = () => {
    const { tg, calls } = fakeTelegramApi()
    const halves: string[] = []
    const session = { closeHalf: async (s: string) => { halves.push(s); return { orderId: 9, status: 'FILLED', avgPrice: '3500', executedQty: '1.000' } } } as unknown as Session
    const app = buildApp(undefined, { tg, chatId: '42', secret: 's3cret', session })
    const press = (chat: number, data: string, secret = 's3cret') => app.request('/tg/webhook', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify({ callback_query: { id: 'cb', data, message: { message_id: 5, chat: { id: chat } } } }),
    })
    return { calls, halves, press }
  }
  it('refuses a request without the secret', async () => {
    const { press, halves } = setup()
    expect((await press(42, 'half:ETHUSDT', 'wrong')).status).toBe(401)
    expect(halves).toEqual([])
  })
  it('ignores every chat but the owner\'s', async () => {
    const { press, halves } = setup()
    await press(99, 'half:ETHUSDT')
    expect(halves).toEqual([])
  })
  it('closes half once, even if the button is pressed twice', async () => {
    const { press, halves, calls } = setup()
    await press(42, 'half:ETHUSDT')
    await press(42, 'half:ETHUSDT')
    expect(halves).toEqual(['ETHUSDT'])
    expect(calls.some(c => c.method === 'editMessageText' && String(c.body.text).includes('closed half of ETH'))).toBe(true)
  })
})

describe('notifier', () => {
  it('warns once per symbol per ten minutes, then sends the recap after the meeting', async () => {
    const { tg, calls } = fakeTelegramApi()
    let t = 1_000_000
    const session = {
      snapshot: async () => [position],
      recap: async () => ({ since: 0, realized: -60, fills: [{ symbol: 'ETHUSDT', side: 'SELL', qty: 2, price: 3480, realizedPnl: -60, time: 1 }], positions: [] }),
    } as unknown as Session
    const n = new Notifier(session, tg, '42', async () => [3600, 3580, 3560, 3540, 3520, 3500], () => t)
    n.armedFor({ at: t, until: t + 3_600_000, symbols: ['ETHUSDT'], cap: 300 })
    expect(await n.tick()).toEqual(['warn:ETHUSDT'])
    expect(await n.tick()).toEqual([])
    t += 3_600_000
    expect(await n.tick()).toEqual(['warn:ETHUSDT', 'recap'])
    expect(calls.filter(c => c.method === 'sendMessage').length).toBe(3)
    expect(calls[0].body.reply_markup).toBeTruthy()
  })
})
