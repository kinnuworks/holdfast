#!/usr/bin/env python3
"""Back-test of Holdfast's liquidation warning, exactly as evidence/EVAL_PLAN.md fixes it.

  python3 -I evidence/backtest.py fetch-brackets   # needs the Binance demo key in server/.env.local
  python3 -I evidence/backtest.py select           # picks the test-slice days by the plan's rule
  python3 -I evidence/backtest.py download         # 1-minute mark-price bars for those days
  python3 -I evidence/backtest.py run              # warnings, metrics, intervals -> evidence/results/

Standard library only. Public data from https://fapi.binance.com (no key) except the
maintenance-margin brackets, which Binance serves only to a signed request.
"""
import datetime as dt
import hashlib
import hmac
import json
import os
import random
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
RESULTS = os.path.join(HERE, "results")
SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT"]
UTC = dt.timezone.utc
SLICE_START, SLICE_END = dt.date(2025, 1, 1), dt.date(2026, 11, 26)
SEED = 20261128
LEVERAGES = [10, 20]
PACE_MIN, WARN_MIN, WARN_DIST = 5, 10, 0.01      # frozen Holdfast rule
MARGIN_CALL, FIXED_DIST = 0.80, 0.05             # baselines
LEAD_MIN, FALSE_WINDOW = 5, 60

sys.path.insert(0, HERE)
from interval import wilson  # noqa: E402


def get(url):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return json.load(r)
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))


def ms(d):
    return int(dt.datetime(d.year, d.month, d.day, tzinfo=UTC).timestamp() * 1000)


def daily_ranges(sym):
    rows, start = [], ms(SLICE_START)
    end = ms(SLICE_END + dt.timedelta(days=1)) - 1
    while start <= end:
        batch = get(f"https://fapi.binance.com/fapi/v1/markPriceKlines?symbol={sym}&interval=1d&startTime={start}&endTime={end}&limit=500")
        if not batch:
            break
        rows += batch
        start = batch[-1][0] + 86_400_000
    out = {}
    for r in rows:
        day = dt.datetime.fromtimestamp(r[0] / 1000, UTC).date()
        if SLICE_START <= day <= SLICE_END:
            out[day.isoformat()] = (float(r[2]) - float(r[3])) / float(r[1])
    return out


def cmd_select():
    ranges = {s: daily_ranges(s) for s in SYMBOLS}
    volatile = set()
    for s in SYMBOLS:
        volatile |= set(sorted(ranges[s], key=lambda d: -ranges[s][d])[:12])
    days = sorted(set.intersection(*(set(r) for r in ranges.values())))
    pooled = {d: sum(ranges[s][d] for s in SYMBOLS) / len(SYMBOLS) for d in days}
    median = sorted(pooled.values())[len(pooled) // 2]
    calm_pool = sorted(d for d in days if pooled[d] < median and d not in volatile)
    calm = sorted(random.Random(SEED).sample(calm_pool, 8))
    sel = {"volatile": sorted(volatile), "calm": calm, "rule": "top 12 daily mark range per symbol, pooled; 8 calm days with random.Random(20261128) from days whose mean range across the three symbols is below the slice median", "median_pooled_range": median}
    os.makedirs(DATA, exist_ok=True)
    json.dump(sel, open(os.path.join(DATA, "days.json"), "w"), indent=1)
    print(f"{len(sel['volatile'])} volatile days, {len(calm)} calm days -> evidence/data/days.json")


def cmd_download():
    sel = json.load(open(os.path.join(DATA, "days.json")))
    sums = []
    for day in sel["volatile"] + sel["calm"]:
        d = dt.date.fromisoformat(day)
        for s in SYMBOLS:
            path = os.path.join(DATA, f"{s}-{day}.json")
            if not os.path.exists(path):
                rows = []
                for half in range(2):
                    rows += get(f"https://fapi.binance.com/fapi/v1/markPriceKlines?symbol={s}&interval=1m&startTime={ms(d) + half * 720 * 60000}&limit=720")
                json.dump(rows, open(path, "w"))
            sums.append(f"{hashlib.sha256(open(path, 'rb').read()).hexdigest()}  {os.path.basename(path)}")
    open(os.path.join(DATA, "SHA256SUMS"), "w").write("\n".join(sums) + "\n")
    print(f"{len(sums)} files; sums in evidence/data/SHA256SUMS")


def env_file():
    path = os.path.join(HERE, "..", "server", ".env.local")
    out = {}
    for line in open(path):
        if "=" in line and line[:1].isupper():
            k, v = line.rstrip("\n").split("=", 1)
            out[k] = v
    return out


def cmd_fetch_brackets():
    env = env_file()
    key, secret = env.get("BINANCE_FUTURES_TESTNET_API_KEY"), env.get("BINANCE_FUTURES_TESTNET_SECRET")
    if not key or not secret:
        sys.exit("fetch-brackets: no Binance demo key in server/.env.local")
    out = {}
    for s in SYMBOLS:
        q = f"symbol={s}&recvWindow=5000&timestamp={int(time.time() * 1000)}"
        sig = hmac.new(secret.encode(), q.encode(), hashlib.sha256).hexdigest()
        req = urllib.request.Request(f"https://demo-fapi.binance.com/fapi/v1/leverageBracket?{q}&signature={sig}", headers={"X-MBX-APIKEY": key})
        body = json.load(urllib.request.urlopen(req, timeout=30))
        b = body[0] if isinstance(body, list) else body
        first = sorted(b["brackets"], key=lambda x: x["bracket"])[0]
        out[s] = {"maintMarginRatio": first["maintMarginRatio"], "notionalCap": first["notionalCap"], "initialLeverage": first["initialLeverage"]}
    out["fetched"] = dt.datetime.now(UTC).isoformat()
    os.makedirs(DATA, exist_ok=True)
    json.dump(out, open(os.path.join(DATA, "brackets.json"), "w"), indent=1)
    print(json.dumps(out))


def liq_price(entry, side, lev, mmr):
    # Isolated one-way position, first bracket (cum = 0), fees ignored.
    return entry * (1 - 1 / lev) / (1 - mmr) if side > 0 else entry * (1 + 1 / lev) / (1 + mmr)


def margin_ratio(entry, mark, side, lev, mmr):
    balance = entry / lev + side * (mark - entry)  # per unit of size
    return float("inf") if balance <= 0 else mark * mmr / balance


def holdfast_warns(closes, side, liq):
    if len(closes) < PACE_MIN + 1:
        return False
    now = closes[-1]
    dist = side * (now - liq) / now
    pace = side * (closes[-PACE_MIN - 1] - now) / PACE_MIN
    gap = side * (now - liq)
    return (pace > 0 and gap / pace <= WARN_MIN) or dist <= WARN_DIST


def simulate(bars, mmr, side, lev, i0):
    entry = bars[i0][4]
    liq = liq_price(entry, side, lev, mmr)
    first = {"holdfast": None, "margin_call": None, "fixed_5pct": None}
    liq_bar, closes = None, [b[4] for b in bars[max(0, i0 - PACE_MIN):i0 + 1]]
    for i in range(i0 + 1, len(bars)):
        _, o, h, l, c = bars[i]
        if (side > 0 and l <= liq) or (side < 0 and h >= liq):
            liq_bar = i
            break
        closes.append(c)
        if first["holdfast"] is None and holdfast_warns(closes, side, liq):
            first["holdfast"] = i
        if first["margin_call"] is None and margin_ratio(entry, c, side, lev, mmr) >= MARGIN_CALL:
            first["margin_call"] = i
        if first["fixed_5pct"] is None and side * (c - liq) / c <= FIXED_DIST:
            first["fixed_5pct"] = i
    return first, liq_bar


def cmd_run():
    sel = json.load(open(os.path.join(DATA, "days.json")))
    brackets = json.load(open(os.path.join(DATA, "brackets.json")))
    rows = []
    for kind in ("volatile", "calm"):
        for day in sel[kind]:
            for s in SYMBOLS:
                raw = json.load(open(os.path.join(DATA, f"{s}-{day}.json")))
                bars = [(r[0], float(r[1]), float(r[2]), float(r[3]), float(r[4])) for r in raw]
                mmr = float(brackets[s]["maintMarginRatio"])
                for i0 in range(0, min(len(bars) - 1, 22 * 60 + 1), 30):
                    for side in (1, -1):
                        for lev in LEVERAGES:
                            first, L = simulate(bars, mmr, side, lev, i0)
                            for rule, w in first.items():
                                hit = L is not None and w is not None and (L - (w + 1)) >= LEAD_MIN
                                # A warning counts as false when no liquidation follows within 60 minutes;
                                # warnings in the day's last 60 minutes without a liquidation can't be judged.
                                if w is None:
                                    false, judged = False, True
                                elif L is not None:
                                    false, judged = (L - w) > FALSE_WINDOW, True
                                else:
                                    judged = (len(bars) - 1 - w) >= FALSE_WINDOW
                                    false = judged
                                rows.append({"day": day, "kind": kind, "symbol": s, "lev": lev, "side": side, "rule": rule,
                                             "liquidated": L is not None, "hit": hit, "false": false, "judged": judged,
                                             "lead": None if (L is None or w is None) else L - (w + 1)})
    os.makedirs(RESULTS, exist_ok=True)
    json.dump(rows, open(os.path.join(RESULTS, "backtest-rows.json"), "w"))
    report = []

    def summarise(label, rs):
        for rule in ("holdfast", "margin_call", "fixed_5pct"):
            r = [x for x in rs if x["rule"] == rule]
            liq = [x for x in r if x["liquidated"]]
            k = sum(x["hit"] for x in liq)
            judged = [x for x in r if x["judged"]]
            f = sum(x["false"] for x in judged)
            lo, hi = wilson(k, len(liq)) if liq else (0, 0)
            flo, fhi = wilson(f, len(judged)) if judged else (0, 0)
            leads = sorted(x["lead"] for x in liq if x["lead"] is not None and x["lead"] >= 0)
            med = leads[len(leads) // 2] if leads else None
            report.append({"slice": label, "rule": rule, "positions": len(r), "liquidated": len(liq), "warned_5min": k,
                           "hit_rate": k / len(liq) if liq else None, "hit_ci": [lo, hi], "false": f, "judged": len(judged),
                           "false_rate": f / len(judged) if judged else None, "false_ci": [flo, fhi], "median_lead_min": med})

    test = [x for x in rows if x["kind"] == "volatile"]
    summarise("volatile, all leverages", test)
    for lev in LEVERAGES:
        summarise(f"volatile, {lev}x", [x for x in test if x["lev"] == lev])
    summarise("volatile, without 2025-10-10", [x for x in test if x["day"] != "2025-10-10"])
    summarise("calm days", [x for x in rows if x["kind"] == "calm"])
    json.dump(report, open(os.path.join(RESULTS, "backtest.json"), "w"), indent=1)

    hf = next(r for r in report if r["slice"] == "volatile, all leverages" and r["rule"] == "holdfast")
    mc = next(r for r in report if r["slice"] == "volatile, all leverages" and r["rule"] == "margin_call")
    fx = next(r for r in report if r["slice"] == "volatile, all leverages" and r["rule"] == "fixed_5pct")
    passed = hf["hit_ci"][0] > mc["hit_rate"] and hf["false_rate"] <= fx["false_rate"]
    lines = ["| Slice | Rule | Liquidated | Warned >= 5 min before | Hit rate (95% CI) | Warned, no liquidation within 60 min | Rate (95% CI) | Median lead (min) |", "|---|---|---|---|---|---|---|---|"]
    for r in report:
        lines.append(f"| {r['slice']} | {r['rule']} | {r['liquidated']} | {r['warned_5min']} | "
                     f"{(r['hit_rate'] or 0):.3f} ({r['hit_ci'][0]:.3f}-{r['hit_ci'][1]:.3f}) | {r['false']} of {r['judged']} | "
                     f"{(r['false_rate'] or 0):.3f} ({r['false_ci'][0]:.3f}-{r['false_ci'][1]:.3f}) | {r['median_lead_min']} |")
    lines.append("")
    lines.append(f"Success rule (EVAL_PLAN): {'MET' if passed else 'NOT MET'}")
    open(os.path.join(RESULTS, "backtest.md"), "w").write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    cmds = {"select": cmd_select, "download": cmd_download, "fetch-brackets": cmd_fetch_brackets, "run": cmd_run}
    if len(sys.argv) != 2 or sys.argv[1] not in cmds:
        sys.exit(__doc__)
    cmds[sys.argv[1]]()
