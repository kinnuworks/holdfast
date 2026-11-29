// Reads a spoken plan. Deterministic on purpose: money never depends on a model's guess.

const UNITS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }

/** "three hundred and fifty" -> 350, "1,200" -> 1200, "2.5k" -> 2500, "ten k" -> 10000, "twenty four hundred" -> 2400 */
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 }
/** Words that may follow the amount without changing it ("three hundred please", "for this meeting"). */
const FILLER = new Set(['please', 'thanks', 'thank', 'you', 'today', 'now', 'for', 'this', 'the', 'meeting', 'call',
  'total', 'in', 'overall', 'all', 'across', 'on', 'my', 'positions', 'everything', 'ok', 'okay'])

type Last = 'none' | 'digits' | 'unit' | 'teen' | 'tens' | 'tensUnit' | 'hundred' | 'scale'

/**
 * Returns null instead of guessing when the words don't say one plain dollar amount. The amount must be the
 * whole phrase, apart from a few filler words after it: "one two three", "one hundred or two hundred",
 * "one point five thousand" and "100 200" are refused, never read as some number.
 */
export function parseAmount(text: string): number | null {
  // A comma must separate thousands ("1,200"); "1,00" or "10,0000" is a mishearing, not an amount.
  if (/\d,(?!\d{3}(?!\d))/.test(text)) return null
  const t = text.toLowerCase().replace(/[$,]/g, '').replace(/\b(dollars?|bucks|usd|usdt)\b/g, ' ').trim()
  // A loss cap is a positive dollar amount: no signs, cents, percentages or exponents.
  if (/(^|\s)(minus|negative)\b|-\s*\d|\b(cents?|percent|per\s*cent)\b|%|\d\s*e\s*\d/.test(t)) return null
  const words = t.replace(/(\d)(k|m)\b/g, '$1 $2').split(/[\s-]+/).filter(Boolean)
  let total = 0, current = 0, seen = false, last: Last = 'none', lastScale = Infinity, i = 0
  for (; i < words.length; i++) {
    const w = words[i]
    if (w === 'and' || w === 'a') continue
    if (/^\d+(\.\d+)?$/.test(w)) {
      if (seen) return null // a number after a number: "100 200"
      current = parseFloat(w); last = 'digits'
    } else if (w in UNITS && UNITS[w] < 10) {
      if (last === 'none' || last === 'hundred' || last === 'scale') last = 'unit'
      else if (last === 'tens') last = 'tensUnit'
      else return null // "one two", "sixteen five", "twenty five three"
      current += UNITS[w]
    } else if (w in UNITS) {
      if (!(last === 'none' || last === 'hundred' || last === 'scale')) return null // "twenty eleven"
      current += UNITS[w]; last = 'teen'
    } else if (w in TENS) {
      // Prices said in pairs: "sixteen seventy" is 1,670, "one fifty" is 150, "twenty five thirty" is 2,530.
      if (last === 'none' || last === 'hundred' || last === 'scale') current += TENS[w]
      else if ((last === 'unit' || last === 'teen' || last === 'tensUnit') && current < 100) current = current * 100 + TENS[w]
      else return null // "twenty thirty", "100 fifty"
      last = 'tens'
    } else if (w === 'hundred') {
      if (last === 'none' || last === 'scale') current = 100
      else if (last !== 'hundred' && current > 0 && current < 100) current *= 100
      else return null // "one fifty hundred", "hundred hundred"
      last = 'hundred'
    } else if (w in SCALE) {
      const s = SCALE[w]
      if (s >= lastScale || last === 'scale') return null // "one thousand thousand"
      total += (last === 'none' ? 1 : current) * s; current = 0; lastScale = s; last = 'scale'
    } else break
    seen = true
  }
  // Whatever follows the amount must be filler: "or two hundred", "on each position", "point five" are refused.
  if (!seen || !words.slice(i).every(w => FILLER.has(w))) return null
  const amount = total + current
  // Nobody caps a loss at more than a billion dollars: a number that long was misheard.
  return Number.isFinite(amount) && amount <= 1e9 ? amount : null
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

/** Negations that still state a cap ("don't lose more than 500", "risk no more than 1.5k"). */
const CAP_NEGATIONS = /\b(?:(?:don'?t|do\s+not|never)\s+lose\s+more\s+than|no\s+more\s+than|not\s+more\s+than)\b/g

export function parseSpokenPlan(transcript: string): SpokenPlan {
  const t = transcript.toLowerCase().replace(/[!?]|\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim() // keep decimal points
  // Any other negation ("do not cap my loss at one hundred") is refused rather than read as a cap.
  if (/\b(?:not|don'?t|never|no|cancel|stop|remove|without)\b/.test(t.replace(CAP_NEGATIONS, ' '))) {
    return { error: `That sounded like "don't" or "cancel", so nothing was set. Say a cap like "cap my loss at three hundred".` }
  }
  for (const re of CAP_PATTERNS) {
    const m = t.match(re)
    if (m) {
      const amount = parseAmount(m[1])
      if (amount !== null && amount > 0) return { cap: amount }
    }
  }
  return { error: `Didn't catch a loss cap in "${transcript.trim()}". Try "cap my loss at three hundred".` }
}
