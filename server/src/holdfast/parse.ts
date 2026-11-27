// Reads a spoken plan. Deterministic on purpose: money never depends on a model's guess.

const UNITS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }

/** "three hundred and fifty" -> 350, "1,200" -> 1200, "2.5k" -> 2500, "twenty four hundred" -> 2400 */
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, hundred: 100, m: 1e6, million: 1e6 }

/** Returns null instead of guessing when the words don't say a plain dollar amount. */
export function parseAmount(text: string): number | null {
  const t = text.toLowerCase().replace(/[$,]/g, '').replace(/dollars?|bucks|usd|usdt/g, ' ').trim()
  // A loss cap is a positive dollar amount: no signs, cents, percentages or exponents.
  if (/(^|\s)(minus|negative)\b|-\s*\d|\b(cents?|percent|per\s*cent)\b|%|\d\s*e\s*\d/.test(t)) return null
  const num = t.match(/(\d+(?:\.\d+)?)\s*(k|thousand|hundred|million|m)?\b/)
  if (num) return parseFloat(num[1]) * (num[2] ? SCALE[num[2]] : 1)
  const words = t.split(/[\s-]+/).filter(w => w && w !== 'and' && w !== 'a')
  let total = 0, current = 0, seen = false
  for (const w of words) {
    if (w in UNITS) { current += UNITS[w]; seen = true }
    // Prices said in pairs: "sixteen seventy" is 1,670 and "one fifty" is 150, as people say them.
    else if (w in TENS) { current = current > 0 && current < 100 ? current * 100 + TENS[w] : current + TENS[w]; seen = true }
    else if (w === 'hundred') { current = (current || 1) * 100; seen = true }
    else if (w === 'thousand') { total += (current || 1) * 1000; current = 0; seen = true }
    else if (w === 'million') { total += (current || 1) * 1_000_000; current = 0; seen = true }
    else if (seen) break
  }
  return seen ? total + current : null
}

export type SpokenPlan = { cap: number } | { error: string }

const CAP_PATTERNS = [
  /(?:cap|limit|keep)\s+(?:my\s+|the\s+)?loss(?:es)?\s+(?:at|to|under|below)\s+(.+)/,
  /(?:max(?:imum)?|most)\s+(?:i\s+can\s+)?(?:loss|lose)\s+(?:is\s+|of\s+)?(.+)/,
  /(?:don'?t|do\s+not|never)\s+lose\s+more\s+than\s+(.+)/,
  /(?:risk|lose)\s+(?:no\s+more\s+than\s+|at\s+most\s+|up\s+to\s+)?(.+)/,
  // Speech-to-text often mishears the first word ("cat my loss", "cab the loss"): "loss ... at <amount>" is enough.
  /\bloss(?:es)?\s+(?:at|to|under|below|of)\s+(.+)/,
]

export function parseSpokenPlan(transcript: string): SpokenPlan {
  const t = transcript.toLowerCase().replace(/[!?]|\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim() // keep decimal points
  for (const re of CAP_PATTERNS) {
    const m = t.match(re)
    if (m) {
      const amount = parseAmount(m[1])
      if (amount !== null && amount > 0) return { cap: amount }
    }
  }
  return { error: `Didn't catch a loss cap in "${transcript.trim()}". Try "cap my loss at three hundred".` }
}
