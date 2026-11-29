# Holdfast

Five minutes before a meeting, your Even G2 glasses show who you're meeting, each position's open PnL, and which trade has no stop. Hold the ring, say "cap my loss at one hundred", tap once, and the stops are resting on Binance.

It needs the glasses because the moment comes in a corridor on the way into a room, where you can't stop to unlock a phone and open an exchange app. The glasses show one card and the ring confirms it.

![Holdfast in the Even Hub simulator on Binance's demo exchange: the card five minutes before a meeting, the read-back of a cap, and the stops placed with their order IDs](docs/holdfast-walk.gif)

Live preview: https://holdfast-production-2a619835.up.railway.app (the same glasses screens in a browser, on our own Binance demo account)

Demo video (2 min 19 s): https://youtu.be/5FNPmbQAjTk

## Try it in 30 seconds
1. Open https://holdfast-production-2a619835.up.railway.app. It connects to our Binance demo account by itself.
2. The card shows the next meeting and the demo account's open positions.
3. Press and hold "Hold to speak", say a cap such as "cap my loss at one hundred", and let go (or press Tap to use the $100 cap). Press Tap on the read-back: the stops go to Binance's demo exchange and the card shows their order IDs.
4. On G2 glasses: install `holdfast.ehpk` from the [GitHub release](https://github.com/kinnuworks/holdfast/releases/tag/v0.1.0) in the Even app's developer mode. It pairs itself with the same demo account; hold the ring to speak and tap to place.

## Who it's for, and why now
Crypto futures traders who hold leveraged positions through a working day. The exchange's own warning can come too late: one Binance user wrote that "the full liquidation was executed 7 seconds before I received the 80% margin warning notification", and Binance's futures FAQ says its margin and liquidation notices "cannot guarantee timely delivery". Plenty of positions run without a stop because the trader expects to be watching; the trouble starts when they can't, as for the trader who told Business Insider he lost $1,800 on a stock because he was stuck in a work meeting. Crypto prop-firm traders are the sharpest case. Their loss limits are hard: Kraken Prop's help page says of its 3% daily loss limit, "There is no warning before the breach triggers", and at Breakout a breach means "all positions are automatically closed, the account is permanently disabled". Their accounts are exchange demo accounts: HyroTrader runs all trading on demo accounts with real exchange data, connects its challenges to traders' own Bybit Demo API keys, and counted 24,580 traders onboarded (its own figure, October 2025). Exchanges are moving in: Kraken bought the prop firm Breakout in September 2025 and launched Kraken Prop in May 2026. Drawdown guards for prop-firm accounts already sell on the MQL5 Market for MetaTrader (for example Prop Firm Risk Guardian PRO, a paid edition). Holdfast runs on Binance today; Bybit is the next exchange.

Why now: G2 puts a private display in everyday eyewear with an open SDK, and since December 2025 Binance runs stop orders on its own conditional-order service (Algo Service), so a stop set from the glasses rests on the exchange. The glasses app itself can be suspended in the background, which is why nothing depends on it staying open.

## How it works
Terms, briefly: a **stop** is an order that closes a position when the price reaches a level; **close-only** means it can only close, never open or grow a position; the **mark price** is the exchange's fair price, which it uses for stops and liquidations; **liquidation** is the exchange closing a leveraged position because its margin ran out; **USDⓈ-M** is Binance's USDT-margined futures.

The server reads your next meeting from a private iCal link, and your open positions and resting stops from Binance USDⓈ-M futures. The glasses show the meeting, each position, and which one has no stop.

You hold the R1 ring (or the temple) and speak. The glasses microphone sends raw audio to our server, where a small Whisper model turns it into text, so no audio goes to a third party. A deterministic parser reads the cap; no AI model decides anything about money.

The server splits the cap across your open positions in proportion to their size. Each stop is a close-only order on the mark price with Binance's price protection, never past the position's liquidation price, and rounded so that rounding never adds loss. The read-back shows each stop and what it would cost if it fills, and one tap places them.

The stops rest on Binance's own conditional-order service, so they keep working if the glasses, the phone or our server go away.

This is the whole order Holdfast sends for each stop ([server/src/exchange/binance.ts](server/src/exchange/binance.ts)): a close-only stop-market on the mark price, with Binance's price protection and a fixed client id, so tapping twice can't place it twice.

```ts
placeCloseStop(o: { symbol: string; positionSide: 1 | -1; trigger: number; clientAlgoId: string }) {
  return this.signed<AlgoOrder>('POST', '/fapi/v1/algoOrder', {
    algoType: 'CONDITIONAL', symbol: o.symbol, side: o.positionSide > 0 ? 'SELL' : 'BUY', type: 'STOP_MARKET',
    triggerPrice: o.trigger, closePosition: 'true', workingType: 'MARK_PRICE', priceProtect: 'true',
    clientAlgoId: o.clientAlgoId, newOrderRespType: 'RESULT',
  })
}
```

The card also shows each position's open profit and loss from the exchange, and the total. Saying "tell me if ETH drops below sixteen hundred" sets a price alert instead: the server watches the mark price, even with the app closed, and the glasses show it once, with one tap to close half if you hold that coin.

During the meeting the glasses stay quiet. They interrupt only when a position would reach its liquidation price within ten minutes at the current pace, and that card has one action: close half.

## Telegram
Holdfast also runs in a Telegram chat, through a bot on Telegram's official Bot API ([server/src/holdfast/bot.ts](server/src/holdfast/bot.ts)):
- Five minutes before a meeting it sends the same card as the glasses (who you're meeting, each position with its PnL, which has no stop) with a "Use your $100 cap" button. The button brings the read-back with Place on Binance and Cancel, and Place answers with the exchange's order IDs.
- `/status` shows the card at any time. Typing a cap ("cap my loss at 100") or an alert ("tell me if ETH drops below 1600") works like saying it on the glasses, through the same parser, with the same refusals.
- Liquidation warnings, fired alerts and the recap after the meeting arrive there too, with a Close half button.

Why both: an Even Hub app can only show things while it is the app open on the glasses ("Plugins are foreground-only on the glasses", Even Hub FAQ), while the Even app shows Telegram alerts on G2 (Gizmodo's G2 review), though they can't be answered there. So when Holdfast isn't open, the chat carries the warning to your glasses and phone, and its buttons act on it. On a private setup the bot answers only its owner's chat; on the public demo account any chat will be able to try it once the demo's bot is connected (not yet: its handle goes here then).

## Safety and data
- Money: Holdfast only places close-only stops (`closePosition`: they can only close a position) and reduce-only market orders, so it can't open or grow a position ([server/src/exchange/binance.ts](server/src/exchange/binance.ts)). Stops trigger on the mark price with Binance's price protection and never sit past the liquidation price ([server/src/holdfast/plan.ts](server/src/holdfast/plan.ts)). A tap arms exactly the plan the glasses read back, and the server checks the positions again before placing anything ([server/src/holdfast/session.ts](server/src/holdfast/session.ts)).
- Which exchange: the server refuses any Binance host except the demo one unless `ALLOW_LIVE=1` is set, and the public demo can never run live ([server/src/holdfast/guard.ts](server/src/holdfast/guard.ts)).
- Keys: the exchange key lives only on the server. The glasses app holds a pairing token and nothing else, and its `app.json` lets it talk to our server only.
- Voice: the glasses' audio goes to our own server, where a local Whisper model transcribes it; no audio goes to a third party, and none is kept. A deterministic parser reads the cap, and anything unclear is refused, not guessed. Transcription: [server/src/whisper.ts](server/src/whisper.ts); the parser: [server/src/holdfast/parse.ts](server/src/holdfast/parse.ts).
- Calendar: the private iCal link is read for the next meeting and cached for a minute in memory; nothing about meetings is stored.
- Limits: upload and request-size limits, a per-address rate limit, a cooldown on "close half", and constant-time token checks ([server/src/holdfast/guard.ts](server/src/holdfast/guard.ts), [server/src/holdfast/routes.ts](server/src/holdfast/routes.ts)).

## How it uses Even Hub
- `@evenrealities/even_hub_sdk` text containers for every card, with lower text brightness for the less important lines: [app/src/render/bridge.ts](app/src/render/bridge.ts), [app/src/core/cards.ts](app/src/core/cards.ts)
- Ring and temple input (tap, swipe, long press and release), with the source of each gesture: [app/src/render/bridge.ts](app/src/render/bridge.ts)
- The glasses microphone (`audioControl`, raw PCM) for the spoken cap: [app/src/render/mic.ts](app/src/render/mic.ts)
- Bridge local storage for the pairing token and your usual cap: [app/src/render/mic.ts](app/src/render/mic.ts)
- The `app.json` network whitelist (our server only) and microphone permission: [app/app.json](app/app.json)

## Run it yourself
Needs Node 20 or newer.

```bash
npm install
npm run build
```

The server holds the exchange key; the glasses app never sees it:

```bash
cd server
BINANCE_FUTURES_TESTNET_API_KEY=... BINANCE_FUTURES_TESTNET_SECRET=... HOLDFAST_TOKEN=pick-a-token HOLDFAST_ICS_URL=https://.../basic.ics node dist/index.js
```

- The Binance keys come from Binance Demo Trading (demo.binance.com, API Management, with Futures enabled and withdrawals off).
- `HOLDFAST_ICS_URL` is your calendar's private iCal address (in Google Calendar: Settings, your calendar, "Secret address in iCal format").

To run the glasses app in the Even Hub simulator:

```bash
npx evenhub-simulator "http://127.0.0.1:8787/?token=pick-a-token&cap=100"
```

On G2, run `npx evenhub qr --url "http://<your-computer's-ip>:8787/?token=pick-a-token&cap=100"` and scan the code with the Even app.

`./check.sh` runs the type checks, the unit tests, the build, and a walk through the demo path in the official simulator against the Binance demo account.

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the type checks, lint, the 182 unit tests and the build on every push; the results are in the repository's Actions tab.

### Tests and error handling
- Stop sizing: the loss if every stop fills never exceeds the cap, no stop sits past liquidation, rounding never adds loss ([plan.test.ts](server/src/holdfast/plan.test.ts)).
- Speech: number words, prices said in pairs, and refusals for anything unclear: minus signs, cents, percentages, "or", negations ([plan.test.ts](server/src/holdfast/plan.test.ts), [alerts.test.ts](server/src/holdfast/alerts.test.ts), [whisper.test.ts](server/src/whisper.test.ts)).
- Exchange: request signing checked against Binance's documented example, which stops count as protection, idempotent arming, and re-checking positions before placing ([binance.test.ts](server/src/exchange/binance.test.ts), [session.test.ts](server/src/holdfast/session.test.ts)).
- Calendar: time zones, recurring meetings, moved and cancelled instances ([calendar.test.ts](server/src/holdfast/calendar.test.ts)).
- Server hardening: pairing token, rate limit, body limits, demo-host pin ([routes.test.ts](server/src/holdfast/routes.test.ts), [hardening.test.ts](server/src/holdfast/hardening.test.ts), [guard.test.ts](server/src/holdfast/guard.test.ts)).
- Glasses: every card fits the 576 × 288 display, and the card flow from the meeting card to stops placed, warnings and recaps ([cards.test.ts](app/src/core/cards.test.ts), [controller.test.ts](app/src/core/controller.test.ts)).
- Errors reach the glasses as words, not silence: a cap that can't be honoured shows NOT PLACED with the reason, an exchange failure shows CAN'T REACH THE EXCHANGE with Binance's own message, and a dropped exchange read gets one retry (orders never do).

## Evidence

Evidence, stated plainly: no real users yet; it was built for this hackathon. Instead: a back-test on Binance USDⓈ-M mark prices (2025-2026) against an exchange-style margin warning and a fixed distance alert, test orders on a Binance demo account we control, and our own break test of the main claim. Each one reruns from the repo with one command.

> Claim: Holdfast's liquidation warning gave at least 5 minutes' notice on 2,816 of 3,230 liquidations of synthetic positions on the 19 most volatile days of 2025-2026.
> Evidence type: Back-test on public data (Binance USDⓈ-M mark prices, 2025-2026), not real users.
> Data: Binance USDⓈ-M 1-minute mark prices for BTC, ETH and SOL (https://fapi.binance.com, public), on the 19 most volatile days between 2025-01-01 and 2026-11-26, picked by a rule fixed before the run; 10,260 synthetic isolated positions at 10x and 20x. Baseline: our model of Binance's margin call (a warning at an 80% margin ratio) warns 5 minutes ahead on 244 of 3,230 (7.6%); a fixed "within 5% of liquidation" alert on 3,145 of 3,230 (97.4%), but it also warns on 64.7% of positions that aren't liquidated within the next hour.
> Result: 87.2% (95% interval 86.0% to 88.3%), median notice 51 minutes; it warned on 25.1% of positions that weren't liquidated within the hour. The trade-off against the plain 5% alert: about 10 points fewer catches for well under half the false alarms.
> Rerun: `python3 -I evidence/backtest.py select && python3 -I evidence/backtest.py download && python3 -I evidence/backtest.py fetch-brackets && python3 -I evidence/backtest.py run` at commit c20e374 (the plan was committed first, at 9614dad). Limits: synthetic positions on real prices; 1-minute bars, so nothing inside a minute; first margin tier only; fees and funding ignored.

> Claim: on the most volatile days of 2025-2026, Holdfast's widest stop, 0.3% inside the liquidation price, closed first in 82 of 175 positions that a one-hour meeting would otherwise have liquidated. We had set 95% as the bar, so this one failed.
> Evidence type: Back-test on public data (Binance USDⓈ-M mark prices, 2025-2026), not real users.
> Data: the same 19 days and 10,260 synthetic positions; the meeting is the hour after each position opens. Baseline: no stop, where 175 of 10,260 positions (1.7%; 3.0% at 20x) were liquidated before the meeting ended.
> Result: 46.9% (95% interval 39.6% to 54.2%). In 93 of the misses the liquidation came in the same minute that reached the stop, which 1-minute bars can't split. A cap of half the margin closed 163 of 175 in an earlier minute (93.1%, 88.4% to 96.0%). On 2024 data no buffer up to 3% reached 95%, so the stop stays at 0.3% and a cap well under the margin is what protects you in a crash.
> Rerun: `python3 -I evidence/meeting.py` at commit 0ab7d2d (plan ca770ec) and `python3 -I evidence/buffer_2024.py choose` at commit 1e0ef48. Limits: mark-price bars only; fills and slippage aren't modelled.

> Claim: Holdfast's stops keep working when our app and server are gone.
> Evidence type: Our own break test (we tried to make it fail), on a Binance demo account we control, not real users.
> Data: on 2026-11-27 we armed a plan through Holdfast's own API with stops 0.2% from the mark price on an ETH long and a BTC short, then stopped our server and checked it no longer answered. Baseline: none; this is a pass-or-fail test.
> Result: pass. 79 seconds later Binance filled the ETH stop on its own: 1 ETH at 1,668.24, exchange order 16882899555. One earlier attempt gave no result because the market didn't reach either stop before our watcher hit a network timeout.
> Rerun: `node evidence/break-test.mjs 120` at commit 49f1f5b. Limits: one fill on the demo exchange; it shows where the stop lives, not how fast a live market fills it.

> Claim: a spoken cap is read right or refused, never read wrong.
> Evidence type: Our own break test (we tried to make it fail), with synthetic voices, not real users.
> Data: 8 cap phrases and 3 phrases that aren't caps, each spoken by 8 macOS English voices (US, UK, Australian, Irish, Indian and South African accents), through the same speech path as the glasses. Baseline: none; any wrong cap fails it.
> Result: 58 of 64 caps read right (90.6%, 95% interval 81.0% to 95.6%), 6 refused and asked again, 0 wrong; all 24 non-cap phrases refused.
> Rerun: `node --import tsx evidence/voice-test.mjs` at commit 2f2222c (first run f1171f5; rerun after a bug check made the parser stricter, same result). Limits: synthetic voices in quiet audio; the parser wasn't tuned to these phrases.

> Claim: from the tap to stops resting on Binance takes about a second.
> Evidence type: Test orders on a Binance demo account we control, not real users.
> Data: 10 rounds on the live server (Railway, Amsterdam) against Binance's demo exchange on 2026-11-28, 20 stops placed. Baseline: none.
> Result: the read-back appears in a median of 0.48 s; the second tap has both stops placed on the exchange and read back in a median of 1.24 s (slowest 1.32 s).
> Rerun: `HOLDFAST_URL=... HOLDFAST_TOKEN=... node evidence/arm-latency.mjs 10`. Limits: one region, one time of day, two positions.

Limits, in numbers: zero real users; the warning's hit rate is 86.0% to 88.3% at 95%; the stop at the edge of liquidation got there first in only 46.9% of crash-minute liquidations; the data covers 2025 and 2026 only. The next real test is a forward run on live demo positions through a volatile week, counting how many liquidations get at least 5 minutes' notice; below 80% would mean the rule needs rework.

## What doesn't work yet
- Everything runs on Binance's demo exchange with demo money, never a live account.
- Only Binance USDⓈ-M futures in one-way mode. Hedge mode, spot and other exchanges aren't supported yet.
- It hasn't run on physical G2 glasses yet, only in the official simulator.
- The Telegram bot is built and tested but not yet connected to the public demo.
- A stop at the very edge of liquidation can lose to a one-minute crash (back-test: 93 of 175 meeting liquidations reached both prices in the same minute); a cap well under the margin is what protects.

## Packaged build
`npm run pack -w app` builds the glasses app and packs it as `holdfast.ehpk` for the Even app. The packaged app talks to the live server above and pairs itself with the public demo account. A built copy is attached to the GitHub release.

## Built during the hackathon
All of Holdfast's own code was written during the build week (Nov 23 to 29, 2026); the git history starts on Nov 27. What existed before Nov 23 and is used as it is: the Even Hub SDK, CLI and simulator; Binance's USDⓈ-M futures API and Demo Trading; open-source libraries (Hono, ical.js, Transformers.js running the Whisper base.en model, Vite, Vitest); and Binance's public mark-price history for the back-test.

## Feature requests for the APIs we used
1. Even Hub: let a background app put one time-critical card on the glasses, with the user's permission. Today the liquidation warning can't appear while another app is open.
2. Even Hub: speech-to-text in the SDK. Every app that takes voice has to run its own model or pay for one; Holdfast runs Whisper on its server.
3. Even Hub: a calendar read permission in `app.json`, so an app can see the next meeting without asking for a private iCal link.
4. Binance: an API key permission that allows only reduce-only and close-position orders, so a protection app can hold a key that can never open or grow a position.
5. Binance Demo Trading: the `/sapi` endpoints (key permissions, transfers between wallets), so apps can check a key's rights and run the track's "Move $500 from spot to margin" for real on demo money.

## Licence
MIT, see [LICENSE](LICENSE).
