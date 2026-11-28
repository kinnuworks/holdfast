// Telegram: the liquidation warning and the after-meeting recap as messages to the user's own
// chat, so they arrive even when Holdfast isn't the app open on the glasses (the Even phone app
// can show Telegram notifications on G2). One chat id, set by the owner, is the only chat ever
// messaged or obeyed.

export type Button = { text: string; data: string }
type Fetch = typeof fetch

export class Telegram {
  constructor(private token: string, private fetchFn: Fetch = fetch) {
    if (!/^\d+:[\w-]{20,}$/.test(token)) throw new Error('TELEGRAM_BOT_TOKEN does not look like a bot token')
  }

  private async call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    const res = await this.fetchFn(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const json = await res.json() as { ok: boolean; result?: T; description?: string }
    if (!json.ok) throw new Error(`Telegram ${method}: ${json.description ?? res.status}`)
    return json.result as T
  }

  send(chatId: string, text: string, buttons: Button[] = []) {
    return this.call<{ message_id: number }>('sendMessage', {
      chat_id: chatId, text, disable_web_page_preview: true,
      ...(buttons.length ? { reply_markup: { inline_keyboard: [buttons.map(b => ({ text: b.text, callback_data: b.data }))] } } : {}),
    })
  }

  edit(chatId: string, messageId: number, text: string, buttons: Button[] = []) {
    return this.call('editMessageText', {
      chat_id: chatId, message_id: messageId, text,
      ...(buttons.length ? { reply_markup: { inline_keyboard: [buttons.map(b => ({ text: b.text, callback_data: b.data }))] } } : {}),
    })
  }

  setCommands(commands: { command: string; description: string }[]) {
    return this.call('setMyCommands', { commands })
  }

  answer(callbackId: string, text: string) {
    return this.call('answerCallbackQuery', { callback_query_id: callbackId, text })
  }

  setWebhook(url: string, secret: string) {
    return this.call('setWebhook', { url, secret_token: secret, allowed_updates: ['callback_query', 'message'] })
  }
}

export type Update = {
  callback_query?: { id: string; data?: string; message?: { message_id: number; chat: { id: number } } }
  message?: { chat: { id: number }; text?: string }
}

const sym = (s: string) => s.replace(/USDT$/, '')
const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString('en-US')}`

export function warningText(w: { symbol: string; side: 1 | -1; minutes: number | null; distance: number }) {
  const when = w.minutes === null ? `is within ${(w.distance * 100).toFixed(1)}% of liquidation` : `would reach liquidation in about ${w.minutes} min at this pace`
  return `Holdfast: ${sym(w.symbol)} ${w.side > 0 ? 'long' : 'short'} ${when}. Your stop is still resting on Binance.`
}

export function recapText(r: { fills: { symbol: string; price: number; realizedPnl: number }[]; realized: number }, cap: number | null) {
  if (!r.fills.length) return 'Holdfast: nothing filled while you were away. Your stops are still resting on Binance.'
  const lines = r.fills.map(f => `${sym(f.symbol)} stop filled at ${f.price.toLocaleString('en-US')} (${f.realizedPnl < 0 ? '-' : '+'}${money(f.realizedPnl)})`)
  const used = r.realized < 0 && cap ? `Loss used: ${money(r.realized)} of your ${money(cap)}.` : ''
  return `Holdfast, while you were away:\n${lines.join('\n')}\n${used}`.trim()
}
