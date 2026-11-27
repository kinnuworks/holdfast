#!/usr/bin/env python3
"""Choose Holdfast's liquidation buffer on the 2024 building slice (evidence/EVAL_PLAN.md, "Changes after the first run").

  python3 -I evidence/buffer_2024.py select     # the 12 widest-range days of 2024 per symbol, pooled
  python3 -I evidence/buffer_2024.py download   # 1-minute mark-price bars for those days
  python3 -I evidence/buffer_2024.py choose     # smallest buffer whose widest stop closes first in >= 95%
  python3 -I evidence/buffer_2024.py test <b>   # the test slice, once, with the chosen buffer

Same positions and meeting as evidence/meeting.py; a bar that reaches both the stop and the
liquidation price counts as a failure.
"""
import datetime as dt
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import backtest  # noqa: E402
from backtest import LEVERAGES, RESULTS, SYMBOLS, get, liq_price, ms  # noqa: E402
from interval import wilson  # noqa: E402

BUILD = os.path.join(backtest.DATA, "building")
GRID = [0.003, 0.005, 0.0075, 0.01, 0.0125, 0.015, 0.02, 0.025, 0.03]
TARGET, MEETING_MIN = 0.95, 60


def reached(bar, side, price):
    return bar[3] <= price if side > 0 else bar[2] >= price


def outcomes(data_dir, days, buffers):
    brackets = json.load(open(os.path.join(backtest.DATA, "brackets.json")))
    res = {b: [0, 0, 0] for b in buffers}  # closed first, meeting liquidations, same bar
    for day in days:
        for s in SYMBOLS:
            raw = json.load(open(os.path.join(data_dir, f"{s}-{day}.json")))
            bars = [(r[0], float(r[1]), float(r[2]), float(r[3]), float(r[4])) for r in raw]
            mmr = float(brackets[s]["maintMarginRatio"])
            for i0 in range(0, min(len(bars) - 1, 22 * 60 + 1), 30):
                if i0 + MEETING_MIN >= len(bars):
                    continue
                window = bars[i0 + 1:i0 + 1 + MEETING_MIN]
                for side in (1, -1):
                    for lev in LEVERAGES:
                        entry = bars[i0][4]
                        liq = liq_price(entry, side, lev, mmr)
                        liq_at = next((k for k, b in enumerate(window) if reached(b, side, liq)), None)
                        if liq_at is None:
                            continue
                        for b in buffers:
                            stop = liq + side * b * entry
                            stop_at = next((k for k, x in enumerate(window) if reached(x, side, stop)), None)
                            res[b][1] += 1
                            res[b][0] += stop_at is not None and stop_at < liq_at
                            res[b][2] += stop_at == liq_at
    return res


def cmd_select():
    backtest.SLICE_START, backtest.SLICE_END = dt.date(2024, 1, 1), dt.date(2024, 12, 31)
    ranges = {s: backtest.daily_ranges(s) for s in SYMBOLS}
    volatile = set()
    for s in SYMBOLS:
        volatile |= set(sorted(ranges[s], key=lambda d: -ranges[s][d])[:12])
    os.makedirs(BUILD, exist_ok=True)
    json.dump({"volatile": sorted(volatile), "rule": "2024, top 12 daily mark range per symbol, pooled"}, open(os.path.join(BUILD, "days.json"), "w"), indent=1)
    print(f"{len(volatile)} building days -> evidence/data/building/days.json")


def cmd_download():
    sel = json.load(open(os.path.join(BUILD, "days.json")))
    sums = []
    for day in sel["volatile"]:
        d = dt.date.fromisoformat(day)
        for s in SYMBOLS:
            path = os.path.join(BUILD, f"{s}-{day}.json")
            if not os.path.exists(path):
                rows = []
                for half in range(2):
                    rows += get(f"https://fapi.binance.com/fapi/v1/markPriceKlines?symbol={s}&interval=1m&startTime={ms(d) + half * 720 * 60000}&limit=720")
                json.dump(rows, open(path, "w"))
            sums.append(f"{hashlib.sha256(open(path, 'rb').read()).hexdigest()}  {os.path.basename(path)}")
    open(os.path.join(BUILD, "SHA256SUMS"), "w").write("\n".join(sums) + "\n")
    print(f"{len(sums)} files; sums in evidence/data/building/SHA256SUMS")


def table(res):
    lines = ["| Buffer (of entry) | Meeting liquidations | Widest stop closed first | Share (95% CI) | Same minute |", "|---|---|---|---|---|"]
    for b, (k, n, same) in res.items():
        lo, hi = wilson(k, n) if n else (0, 0)
        lines.append(f"| {b * 100:.2f}% | {n} | {k} | {k / n if n else 0:.3f} ({lo:.3f}-{hi:.3f}) | {same} |")
    return lines


def cmd_choose():
    sel = json.load(open(os.path.join(BUILD, "days.json")))
    res = outcomes(BUILD, sel["volatile"], GRID)
    chosen = next((b for b in GRID if res[b][1] and res[b][0] / res[b][1] >= TARGET), None)
    lines = ["Building slice (2024):", ""] + table(res) + ["", f"Chosen buffer: {chosen * 100:.2f}% of entry" if chosen else "No buffer in the grid reaches 95%"]
    os.makedirs(RESULTS, exist_ok=True)
    open(os.path.join(RESULTS, "buffer-2024.md"), "w").write("\n".join(lines) + "\n")
    print("\n".join(lines))


def cmd_test(b):
    sel = json.load(open(os.path.join(backtest.DATA, "days.json")))
    res = outcomes(backtest.DATA, sel["volatile"], [0.003, b])
    lines = ["Test slice (2025-2026 volatile days), run once after the buffer was chosen on 2024:", ""] + table(res)
    open(os.path.join(RESULTS, "buffer-test.md"), "w").write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "test" and len(sys.argv) == 3:
        cmd_test(float(sys.argv[2]))
    elif len(sys.argv) == 2 and sys.argv[1] in ("select", "download", "choose"):
        {"select": cmd_select, "download": cmd_download, "choose": cmd_choose}[sys.argv[1]]()
    else:
        sys.exit(__doc__)
