#!/usr/bin/env python3
"""Second question in evidence/EVAL_PLAN.md: a one-hour meeting with and without Holdfast's stops.

  python3 -I evidence/meeting.py      # needs the days from `backtest.py select` and `download`

For every synthetic position on the volatile test days, the meeting is the 60 one-minute bars after
the position opens. Without a stop, is it liquidated before the meeting ends? With Holdfast's widest
stop (0.3% of entry inside liquidation) or a cap of half the margin, does the stop close it first?
A bar that reaches both the stop and the liquidation price counts as a failure.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from backtest import DATA, LEVERAGES, RESULTS, SYMBOLS, liq_price  # noqa: E402
from interval import wilson  # noqa: E402

MEETING_MIN = 60
LIQ_BUFFER = 0.003   # server/src/holdfast/plan.ts
SETTINGS = {"widest stop": None, "cap = half the margin": 0.5}


def reached(bar, side, price):
    _, o, h, l, c = bar
    return l <= price if side > 0 else h >= price


def stop_price(entry, side, lev, liq, cap_share):
    if cap_share is None:
        return liq + side * LIQ_BUFFER * entry
    return entry - side * entry / lev * cap_share


def meeting(bars, i0, side, lev, mmr):
    entry = bars[i0][4]
    liq = liq_price(entry, side, lev, mmr)
    window = bars[i0 + 1:i0 + 1 + MEETING_MIN]
    liq_at = next((k for k, b in enumerate(window) if reached(b, side, liq)), None)
    out = {"liquidated": liq_at is not None, "stops": {}}
    for name, share in SETTINGS.items():
        stop = stop_price(entry, side, lev, liq, share)
        stop_at = next((k for k, b in enumerate(window) if reached(b, side, stop)), None)
        # Closed first only when the stop's bar comes strictly before the liquidation bar.
        out["stops"][name] = {"fired": stop_at is not None,
                              "first": stop_at is not None and (liq_at is None or stop_at < liq_at),
                              "same_bar": stop_at is not None and liq_at is not None and stop_at == liq_at}
    return out


def main():
    sel = json.load(open(os.path.join(DATA, "days.json")))
    brackets = json.load(open(os.path.join(DATA, "brackets.json")))
    rows = []
    for day in sel["volatile"]:
        for s in SYMBOLS:
            raw = json.load(open(os.path.join(DATA, f"{s}-{day}.json")))
            bars = [(r[0], float(r[1]), float(r[2]), float(r[3]), float(r[4])) for r in raw]
            mmr = float(brackets[s]["maintMarginRatio"])
            for i0 in range(0, min(len(bars) - 1, 22 * 60 + 1), 30):
                if i0 + MEETING_MIN >= len(bars):
                    continue
                for side in (1, -1):
                    for lev in LEVERAGES:
                        r = meeting(bars, i0, side, lev, mmr)
                        rows.append({"day": day, "symbol": s, "side": side, "lev": lev, **r})

    report = []
    for label, rs in [("all leverages", rows)] + [(f"{lev}x", [x for x in rows if x["lev"] == lev]) for lev in LEVERAGES]:
        liq = [x for x in rs if x["liquidated"]]
        lo, hi = wilson(len(liq), len(rs))
        entry = {"slice": label, "positions": len(rs), "liquidated_in_meeting": len(liq),
                 "liquidated_share": len(liq) / len(rs), "liquidated_ci": [lo, hi], "stops": {}}
        for name in SETTINGS:
            k = sum(x["stops"][name]["first"] for x in liq)
            same = sum(x["stops"][name]["same_bar"] for x in liq)
            slo, shi = wilson(k, len(liq)) if liq else (0, 0)
            entry["stops"][name] = {"closed_first": k, "same_bar": same, "share": k / len(liq) if liq else None, "ci": [slo, shi]}
        report.append(entry)

    os.makedirs(RESULTS, exist_ok=True)
    json.dump({"rows": len(rows), "report": report}, open(os.path.join(RESULTS, "meeting.json"), "w"), indent=1)
    lines = ["| Slice | Positions | Liquidated in a one-hour meeting, no stop (95% CI) | Widest stop closed it first (95% CI) | Same minute as liquidation | Half-margin cap closed it first (95% CI) |",
             "|---|---|---|---|---|---|"]
    for e in report:
        w, h = e["stops"]["widest stop"], e["stops"]["cap = half the margin"]
        lines.append(f"| {e['slice']} | {e['positions']} | {e['liquidated_in_meeting']} = {e['liquidated_share']:.3f} "
                     f"({e['liquidated_ci'][0]:.3f}-{e['liquidated_ci'][1]:.3f}) | {w['closed_first']} = {(w['share'] or 0):.3f} "
                     f"({w['ci'][0]:.3f}-{w['ci'][1]:.3f}) | {w['same_bar']} | {h['closed_first']} = {(h['share'] or 0):.3f} "
                     f"({h['ci'][0]:.3f}-{h['ci'][1]:.3f}) |")
    allr = report[0]["stops"]["widest stop"]
    lines.append("")
    lines.append(f"Success rule (EVAL_PLAN, second question): {'MET' if (allr['share'] or 0) >= 0.95 else 'NOT MET'}")
    open(os.path.join(RESULTS, "meeting.md"), "w").write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
