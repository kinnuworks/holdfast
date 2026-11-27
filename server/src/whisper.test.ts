import { describe, expect, it } from 'vitest'
import { trimSilence } from './whisper'

describe('silence trimming', () => {
  it('keeps the sound and a little padding, drops the quiet ends', () => {
    const s = new Float32Array(16000 * 3) // 3 s
    for (let i = 16000; i < 24000; i++) s[i] = 0.3 * Math.sin(i / 5) // 0.5 s of sound in the middle
    const t = trimSilence(s)
    expect(t.length).toBeGreaterThan(8000)
    expect(t.length).toBeLessThan(8000 + 2 * 3200 + 640)
  })
  it('returns nothing for pure silence', () => {
    expect(trimSilence(new Float32Array(16000)).length).toBe(0)
  })
})
