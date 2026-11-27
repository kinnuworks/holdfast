# Evaluation plan

This plan is written and committed before any evaluation run. The commit hash and time of this file show that the question, the data, the baseline and the success rule were fixed before any result existed. If something has to change after a run, the change goes under "Changes after the first run" with its reason, and the original lines stay as they were.

There are no real users in this evaluation. Nobody was recruited, messaged or contacted for it, and our own traffic counts as testing, never as usage.

## Question
On the most volatile days of 2025 and 2026, does Holdfast's time-to-liquidation warning give a leveraged position at least 5 minutes' notice before liquidation more often than the exchange-style margin-call warning (margin ratio 80%), without raising more warnings on positions that are not liquidated than a fixed "within 5% of liquidation" alert?

## Metric and threshold
- Metric: (1) hit rate = share of liquidated synthetic positions that got a warning at least 5 minutes before the first 1-minute bar whose mark-price low (long) or high (short) crossed the liquidation price; (2) false-warning rate = share of positions that were warned but not liquidated within the next 60 minutes. Warnings are computed bar by bar from closed 1-minute mark-price bars only (no look-ahead).
- Threshold: hit rate above the margin-call baseline's, and false-warning rate no higher than the fixed-5% baseline's.
- Interval: 95%, from `python3 evidence/interval.py` (Wilson for k of n, bootstrap for a mean or a difference)

## Data
- Dataset: Binance USDⓈ-M futures 1-minute mark-price klines for BTCUSDT, ETHUSDT and SOLUSDT, from the public REST endpoint https://fapi.binance.com/fapi/v1/markPriceKlines (also published at https://data.binance.vision). Public market data; Binance terms of use apply.
- Version or hash: the rerun saves every downloaded day to evidence/data/ and writes the SHA-256 of each file to evidence/data/SHA256SUMS; the committed sums are the version.
- Split: building slice = calendar 2024 (already used for the prototype: the 11 most volatile days and 4 calm days). Test slice = 2025-01-01 to 2026-11-26: the 12 days with the largest daily mark-price range (high minus low over open) for each of the three symbols, pooled and de-duplicated, chosen by that rule alone before any warning is computed on them; plus 8 calm days drawn with random.Random(20261128) from days whose range is below the slice median. 10 October 2025 was looked at in a feasibility check before this plan; it stays in the slice if the rule picks it, and results are also reported without it.

## Baseline
- Whose: (a) the exchange margin call: Binance's futures liquidation FAQ puts liquidation at a margin ratio of 100% and recommends keeping it below 80% (https://www.binance.com/en-AE/support/faq/360033525271); the baseline warns when the computed margin ratio reaches 80%. (b) A fixed distance alert like the exchanges' own liquidation alerts (OKX https://www.okx.com/help/how-do-i-set-up-a-liquidation-alert, Bybit https://bybit.nl/en/help-center/article/Liquidation-Alert): warn when mark price is within 5% of the liquidation price. Neither publishes a score on this split.

## Success rule
On the test slice: Holdfast's hit rate beats the margin-call baseline's and the low end of its 95% Wilson interval is above the baseline's point estimate; and Holdfast's false-warning rate is at or below the fixed-5% baseline's point estimate. The warning rule is frozen as prototyped on the building slice: warn when the time to liquidation at the average pace of the last 5 closed minutes is 10 minutes or less, or when mark price is within 1% of liquidation. Positions: isolated, opened every 30 minutes from 00:00 to 22:00 UTC, long and short, at 10x and 20x, held to liquidation or day end; liquidation price from entry, leverage and the symbol's first-tier maintenance margin rate as published by Binance for that symbol on the day of the run (recorded in evidence/data/). Results reported per leverage and pooled.

## Models and seeds
- Models: none.
- Seeds: 20261128 (calm-day draw). Everything else is deterministic.

## How results are reported
Every result names its kind at first mention, gives n, the source, the period and a 95% interval, and links its rerun command and commit. Measured numbers and estimates are kept apart, and failures are shown next to successes.

| Kind | Label at first mention | Travels with the number | Never used for this kind |
|---|---|---|---|
| Replay on public data | Back-test on public data (<dataset>, <years>) | n records, source and licence, period, whose baseline, 95% interval, rerun command and commit | `users`, `patients helped`, `customers`, `pilot`, `deployed with`, `proven`, `clinically validated` |
| Estimate from a replay | Estimate, not an observed result | the assumptions, and the data fields used to price it | `impact achieved`, `saved X hours for users`, `lives saved` |
| Real public system | Test transactions from wallets we control (addresses listed), or replayed in our own forks | counts, links, addresses | `users`, `volume`, `traction` |
| Break test | Our own break test (we tried to make it fail) | what we tried, how many attempts, what broke and what we fixed | `users`, `testers`, `validated` |

The README and the submission text open their evidence section with one line before any number:

> Evidence, stated plainly: no real users yet; it was built for this hackathon. Instead: <a back-test on <dataset> against <published baseline>>, <test transactions from wallets we control>, <our own break test of <the main claim>>. Each one reruns from the repo with one command.

Then one card per claim:

> Claim: <product> <does k of n <cases>> at <budget>.
> Evidence type: <label from the table above>, not real users.
> Data: <dataset, link, licence>, <period>, <n rows>. Baseline: <source> scores <x> on the same split.
> Result: <y> (95% interval <a> to <b>).
> Rerun: `<command>` at commit <hash>. Limits: <historical data, no live behaviour; any specific skew>.

Then a short limits paragraph, in numbers: zero real users, the interval, the data's years, and the next real test, with the metric and threshold that would change the conclusion.

## Clarifications before the first run (2026-11-27 21:53 IST, committed before any test-slice day is downloaded)
- Calm days: a day's range is the mean of the three symbols' daily mark-price range (high minus low over open); calm days come from days below the median of that mean, excluding the volatile days.
- Liquidation price: isolated one-way position in the symbol's first bracket (cumulative amount 0), fees and funding ignored: long entry x (1 - 1/leverage) / (1 - mmr); short entry x (1 + 1/leverage) / (1 + mmr).
- A position opens at the close of its opening bar (every 30th bar from 00:00 to 22:00 UTC). Warnings are evaluated at each later bar's close; the pace uses the closes of the previous 5 closed bars. Liquidation is the first bar whose low (long) or high (short) reaches the liquidation price.
- Lead = minutes between the end of the warning bar and the start of the liquidation bar; a hit needs lead of at least 5.
- False warning: a warned position with no liquidation within 60 minutes of the warning bar. The false-warning rate's denominator is every position whose outcome can be judged; a warning in the day's last 60 minutes with no liquidation that day can't be judged and is left out of both counts.
- Margin-call baseline: margin ratio = mark x mmr / (entry / leverage + side x (mark - entry)), warning at 80%.
- Script: evidence/backtest.py (select, download, fetch-brackets, run). The maintenance rates come from GET /fapi/v1/leverageBracket on the demo host (a signed request) and are saved to evidence/data/brackets.json.

## Second question: a one-hour meeting with and without the stops (added 2026-11-28 03:29 IST, committed before its run)
This question was added after the first run. It uses the same test-slice days, which were already opened for the first question; nothing in Holdfast's stop placement was set or changed on them (the 0.3% liquidation buffer is in server/src/holdfast/plan.ts since the first build).
- Question: on the most volatile days of 2025 and 2026, how often is a leveraged position left without a stop through a one-hour meeting liquidated before the meeting ends, and how often do the stops Holdfast places close it first?
- Positions: the first question's grid on the volatile days (isolated, opened at every 30th bar from 00:00 to 22:00 UTC, long and short, 10x and 20x, first-bracket liquidation price). The meeting is the 60 one-minute bars after the opening bar.
- Stops, two settings: (a) the widest stop Holdfast will place, 0.3% of the entry price inside the liquidation price (what any cap larger than the position can lose turns into); (b) a cap of half the position's margin (stop where the loss equals half the margin). A stop triggers on the first bar whose mark-price low (long) or high (short) reaches it.
- Metric: among positions liquidated during the meeting without a stop, the share the stop closes first. A bar that reaches both the stop and the liquidation price counts as a failure (liquidation assumed first), because a 1-minute bar can't say which came first. Interval: 95% Wilson.
- Also reported: the share of all positions liquidated during the meeting without a stop, per leverage.
- Success rule: setting (a) closes the position first in at least 95% of the meeting liquidations (point estimate).
- Limits stated with the result: mark-price bars only; Binance triggers stop-market orders on the mark price and fills them at market, so the fill price and slippage are not modelled; fees and funding ignored.
- Script: evidence/meeting.py (reads the downloaded days, writes evidence/results/meeting.md and meeting.json).

## Changes after the first run
- 2026-11-28 03:30 IST, second question: the success rule was NOT MET (the widest stop, 0.3% of entry inside liquidation, closed first in 82 of 175 meeting liquidations; 93 of the misses were bars that reached both prices). Result kept as it is in evidence/results/meeting.md. Change to the product, fixed here before any new run: the liquidation buffer is chosen on the building slice only (calendar 2024, the 12 days with the largest daily mark-price range per symbol, pooled, selected by the same rule as the test slice), as the smallest value in {0.3%, 0.5%, 0.75%, 1%, 1.25%, 1.5%, 2%, 2.5%, 3%} of entry at which the widest stop closes first in at least 95% of that slice's meeting liquidations (same counting: a bar that reaches both is a failure). Then the test slice is run once with the chosen buffer and reported next to the 0.3% result, labelled as measured after a change prompted by the test slice. Script: evidence/buffer_2024.py.
- 2026-11-28 03:32 IST, buffer choice on 2024 (evidence/results/buffer-2024.md): no buffer in the grid reached 95% (0.3%: 54 of 159; 2%: 146 of 159; 3%: 150 of 159). By the rule above, no buffer is chosen, the product keeps 0.3%, and the test slice is not rerun. What it shows: most liquidations inside a one-hour meeting happen in a single minute that also reaches any stop near liquidation, and 1-minute bars can't say which came first; a cap well under the margin is what protects (half the margin: 163 of 175 closed in an earlier minute on the test slice).
