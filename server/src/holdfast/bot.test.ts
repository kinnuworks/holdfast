import { describe, expect, it } from 'vitest'
import { buildApp } from '../app'
import { Alerts } from './alerts'
import { Bot } from './bot'
import { Notifier } from './notifier'
import type { Session } from './session'
import { Telegram } from './telegram'

/** A stand-in for api.telegram.org that records every call. */
function fakeTelegramApi() {
  const calls: { method: string; body: Record<string, unknown> }[] = []
  const fetchFn = (async (url: string, init: { body: string }) => {
    calls.push({ method: url.split('/').pop()!, body: JSON.parse(init.body) })
    return { json: async () => ({ ok: true, result: { message_id: 7 } }), status: 200 }
  }) as unknown as typeof fetch
  return { tg: new Telegram('123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ', fetchFn), calls }
}

const positions = [
  { symbol: 'BTCUSDT', side: -1 as const, qty: 0.03, mark: 59300, liq: 62667, tickSize: 0.1, pnl: 18.3 },
  { symbol: 'ETHUSDT', side: 1 as const, qty: 1, mark: 1664, liq: 1591, tickSize: 0.01, pnl: -21.2 },
]
const meetingAt = (t: number) => ({ title: 'Sample: call with Dana', start: new Date(t + 4 * 60_000), end: new Date(t + 30 * 60_000) })

function setup(opts: { demo?: boolean } = {}) {
  const { tg, calls } = fakeTelegramApi()
  const t = Date.parse('2026-11-29T08:26:00Z')
  const armed: string[] = []
  const session = {
    snapshot: async () => positions,
    propose: async (cap: number) => ({ planId: 'abcdef123456', positions, plan: { ok: true, cap, totalLoss: 100, lines: [
      { symbol: 'BTCUSDT', side: -1, action: 'place', stop: 61500.2, lossAtStop: 52 },
      { symbol: 'ETHUSDT', side: 1, action: 'place', stop: 1615.86, lossAtStop: 48 },
    ] } }),
    arm: async (id: string) => { armed.push(id); return { placed: [{ algoId: 1000000305530650, symbol: 'BTCUSDT', triggerPrice: '61500.2' }, { algoId: 1000000305530653, symbol: 'ETHUSDT', triggerPrice: '1615.86' }], kept: [], cap: 100, symbols: ['BTCUSDT', 'ETHUSDT'] } },
    closeHalf: async () => ({ orderId: 9, status: 'FILLED', avgPrice: '1664', executedQty: '0.500' }),
  } as unknown as Session
  const alerts = new Alerts()
  const bot = new Bot({ tg, session, ownerChat: '42', demo: opts.demo ?? false, meeting: async () => meetingAt(t), closes: async () => [1664], alerts, defaultCap: 100, now: () => t })
  const app = buildApp(undefined, { tg, chatId: '42', secret: 's3cret', session, bot, demo: opts.demo ?? false })
  const post = (update: unknown) => app.request('/tg/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 's3cret' }, body: JSON.stringify(update),
  })
  const say = (chat: number, text: string) => post({ message: { chat: { id: chat }, text } })
  const press = (chat: number, data: string) => post({ callback_query: { id: 'cb', data, message: { message_id: 5, chat: { id: chat } } } })
  const sent = () => calls.filter(c => c.method === 'sendMessage' || c.method === 'editMessageText')
  return { calls, sent, say, press, armed, alerts, bot, tg, session, t }
}

const buttons = (body: Record<string, unknown>) => ((body.reply_markup as { inline_keyboard?: { text: string; callback_data: string }[][] } | undefined)?.inline_keyboard ?? []).flat()

describe('the Telegram bot', () => {
  it('/start shows the card: the meeting, each position with PnL, which has no stop, and the cap button', async () => {
    const { say, sent } = setup()
    await say(42, '/start')
    const m = sent().at(-1)!
    expect(m.body.text).toContain('IN 4 MIN  Sample: call with Dana')
    expect(m.body.text).toContain('BTC short 0.03  +$18  NO STOP')
    expect(m.body.text).toContain('ETH long 1  -$21  NO STOP')
    expect(buttons(m.body).map(b => b.callback_data)).toContain('cap:100')
  })
  it('a typed cap gets the read-back with Place and Cancel, and Place puts the stops on Binance', async () => {
    const { say, press, sent, armed } = setup()
    await say(42, 'cap my loss at one hundred')
    const rb = sent().at(-1)!
    expect(rb.body.text).toContain('Your plan, cap $100')
    expect(rb.body.text).toContain('BTC stop 61,500.2  -$52')
    expect(buttons(rb.body).map(b => b.callback_data)).toEqual(['arm:abcdef123456', 'cancel'])
    await press(42, 'arm:abcdef123456')
    expect(armed).toEqual(['abcdef123456'])
    const done = sent().at(-1)!
    expect(done.method).toBe('editMessageText')
    expect(done.body.text).toContain('#1000000305530650')
    expect(done.body.text).toContain('stay on Binance')
  })
  it('the cap button proposes the usual cap', async () => {
    const { press, sent } = setup()
    await press(42, 'cap:100')
    expect(sent().at(-1)!.body.text).toContain('Your plan, cap $100')
  })
  it('a typed alert is set and confirmed', async () => {
    const { say, sent, alerts } = setup()
    await say(42, 'tell me if ETH drops below sixteen hundred')
    expect(alerts.all().map(a => a.price)).toEqual([1600])
    expect(sent().at(-1)!.body.text).toContain('Alert set: ETH below 1,600')
  })
  it('anything else gets a short help, not a guess', async () => {
    const { say, sent, armed } = setup()
    await say(42, 'one two three')
    expect(sent().at(-1)!.body.text).toMatch(/cap my loss at/)
    expect(armed).toEqual([])
  })
  it('on a private setup only the owner chat is answered', async () => {
    const { say, sent } = setup({ demo: false })
    await say(99, '/start')
    expect(sent()).toEqual([])
  })
  it('on the public demo any chat can try it', async () => {
    const { say, sent } = setup({ demo: true })
    await say(99, '/start')
    expect(String(sent().at(-1)!.body.chat_id)).toBe('99') // Telegram takes the chat id as a number or a string
  })
})

describe('the five-minute heads-up on Telegram', () => {
  it('sends the card once per meeting', async () => {
    const { tg, calls, bot, session, t } = setup()
    const n = new Notifier(session, tg, '42', async () => [1664, 1664, 1664, 1664, 1664, 1664], () => t, undefined, bot)
    await n.tick()
    await n.tick()
    const cards = calls.filter(c => c.method === 'sendMessage' && String(c.body.text).includes('IN 4 MIN'))
    expect(cards).toHaveLength(1)
    expect(buttons(cards[0].body).map(b => b.callback_data)).toContain('cap:100')
  })
})
