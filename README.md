# Holdfast

Five minutes before a meeting, your Even G2 glasses show who you're meeting and which trade has no stop. Hold the ring, say "cap my loss at three hundred", tap once, and the stops are resting on Binance.

It needs the glasses because the moment comes in a corridor on the way into a room, where you can't stop to unlock a phone and open an exchange app. The glasses show one card and the ring confirms it.

Live preview: https://holdfast-production-2a619835.up.railway.app (the same glasses screens in a browser, on our own Binance demo account)

## Try it in 30 seconds
1. Open the live preview link from the submission. It carries a demo pairing token.
2. The card shows the next meeting and the demo account's open positions.
3. Press Hold and type a cap such as "cap my loss at 300" (the browser stands in for the glasses microphone), then press Tap. The stops go to Binance's demo exchange and the card shows their order IDs.

## How it works
The server reads your next meeting from a private iCal link, and your open positions and resting stops from Binance USDⓈ-M futures. The glasses show the meeting, each position, and which one has no stop.

You hold the R1 ring (or the temple) and speak. The glasses microphone sends raw audio to our server, where a small Whisper model turns it into text, so no audio goes to a third party. A deterministic parser reads the cap; no AI model decides anything about money.

The server splits the cap across your open positions in proportion to their size. Each stop is a close-only order on the mark price with Binance's price protection, never past the position's liquidation price, and rounded so that rounding never adds loss. The read-back shows each stop and what it would cost if it fills, and one tap places them.

The stops rest on Binance's own conditional-order service, so they keep working if the glasses, the phone or our server go away.

During the meeting the glasses stay quiet. They interrupt only when a position would reach its liquidation price within ten minutes at the current pace, and that card has one action: close half.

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
npx evenhub-simulator "http://127.0.0.1:8787/?token=pick-a-token&cap=300"
```

On G2, run `npx evenhub qr --url "http://<your-computer's-ip>:8787/?token=pick-a-token&cap=300"` and scan the code with the Even app.

`./check.sh` runs the type checks, the unit tests, the build, and a walk through the demo path in the official simulator against the Binance demo account.

## What doesn't work yet
- Everything runs on Binance's demo exchange with demo money, never a live account.
- Only Binance USDⓈ-M futures in one-way mode. Hedge mode, spot and other exchanges aren't supported yet.
- The browser preview takes a typed cap instead of your voice.
- It hasn't run on physical G2 glasses yet, only in the official simulator.
