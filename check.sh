#!/usr/bin/env bash
# The checks that prove this project works: tests, typecheck, and the end-to-end script
# that walks the demo path in a real browser against the real API, recording a screen
# video of it. Exits non-zero when anything fails.
#
# Keep it fast enough to run often (a few minutes at most), stop any server it starts
# before it exits, and never make a check pass by skipping, weakening or special-casing it.
set -euo pipefail
cd "$(dirname "$0")"

mkdir -p .kit/logs
echo "== typecheck"; npm run -s typecheck > .kit/logs/check-typecheck.log 2>&1 || { tail -30 .kit/logs/check-typecheck.log; exit 1; }
echo "== lint"; npm run -s lint > .kit/logs/check-lint.log 2>&1 || { tail -30 .kit/logs/check-lint.log; exit 1; }
echo "== unit tests"; npm test -s > .kit/logs/check-test.log 2>&1 || { tail -40 .kit/logs/check-test.log; exit 1; }
echo "== build"; npm run -s build > .kit/logs/check-build.log 2>&1 || { tail -30 .kit/logs/check-build.log; exit 1; }
# The glasses app in the official Even Hub simulator, driven through its automation API.
echo "== simulator walk"; node scripts/sim-check.mjs

# Evidence labels: once evidence/EVAL_PLAN.md exists, the public text (README, submission text,
# video script) must label every evidence claim for its kind.
if [ -f evidence/EVAL_PLAN.md ] && [ -f evidence_lint.py ]; then
  python3 -I evidence_lint.py
fi

echo "check.sh: all checks passed"
