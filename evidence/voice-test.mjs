// Voice test: spoken loss caps through Holdfast's real speech path (local Whisper, then the
// deterministic parser), in several synthetic English voices. Synthetic voices are not real
// users; this measures how often the cap read back matches what was said, and that anything
// unclear is refused rather than guessed. macOS only (uses `say` and `afconvert`).
//   node --import tsx evidence/voice-test.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSpokenPlan } from '../server/src/holdfast/parse.ts'
import { transcribePcm } from '../server/src/whisper.ts'

const VOICES = ['Samantha', 'Daniel', 'Karen', 'Moira', 'Rishi', 'Aman', 'Tessa', 'Fred']
const PHRASES = [
  ['Cap my loss at three hundred.', 300],
  ['Cap my loss at two hundred and fifty dollars.', 250],
  ["Don't lose more than five hundred.", 500],
  ['Limit my loss to one thousand.', 1000],
  ['Max loss one fifty.', 150],
  ['Cap the loss at seventy five dollars.', 75],
  ['Cap my loss at twelve hundred.', 1200],
  ['Keep my loss under four hundred.', 400],
]
// Not a cap: must never produce one.
const NOT_CAPS = ['What is the price of bitcoin?', 'Close everything now.', 'Remind me after the meeting.']

const dir = mkdtempSync(join(tmpdir(), 'holdfast-voice-'))
const rows = []
const available = execFileSync('say', ['-v', '?'], { encoding: 'utf8' })
for (const voice of VOICES.filter(v => available.includes(`${v} `))) {
  for (const [text, want] of [...PHRASES, ...NOT_CAPS.map(t => [t, null])]) {
    const aiff = join(dir, 'x.aiff'), wav = join(dir, 'x.wav')
    execFileSync('say', ['-v', voice, '-o', aiff, text])
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, wav])
    const pcm = new Uint8Array(readFileSync(wav)).subarray(44)
    const heard = await transcribePcm(pcm)
    const parsed = parseSpokenPlan(heard)
    const got = 'cap' in parsed ? parsed.cap : null
    rows.push({ voice, said: text, want, heard, got, outcome: got === want ? 'right' : got === null ? 'refused' : 'WRONG' })
  }
}
const caps = rows.filter(r => r.want !== null), others = rows.filter(r => r.want === null)
const summary = {
  voices: [...new Set(rows.map(r => r.voice))],
  caps: { n: caps.length, right: caps.filter(r => r.outcome === 'right').length, refused: caps.filter(r => r.outcome === 'refused').length, wrong: caps.filter(r => r.outcome === 'WRONG').length },
  notCaps: { n: others.length, refused: others.filter(r => r.outcome === 'right').length, wrong: others.filter(r => r.outcome === 'WRONG').length },
}
mkdirSync('evidence/results', { recursive: true })
writeFileSync('evidence/results/voice-test.json', JSON.stringify({ summary, rows }, null, 1))
console.log(JSON.stringify(summary))
for (const r of rows.filter(r => r.outcome !== 'right')) console.log(`${r.outcome}: ${r.voice}: said "${r.said}" heard "${r.heard}" -> ${r.got}`)
