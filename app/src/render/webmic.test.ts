import { describe, expect, it } from 'vitest'
import { toPcm16k } from './webmic'

describe('browser microphone', () => {
  it('resamples 48 kHz to 16 kHz, 16-bit little-endian', () => {
    const one = new Float32Array(48000).fill(0.5)
    const pcm = toPcm16k(one, 48000)
    expect(pcm.length).toBe(16000 * 2)
    expect(new DataView(pcm.buffer).getInt16(0, true)).toBe(16383) // 0.5 x 32767, truncated
  })
  it('clips out-of-range samples', () => {
    const pcm = toPcm16k(new Float32Array([2, -2, 2, -2, 2, -2]), 16000)
    const v = new DataView(pcm.buffer)
    expect([v.getInt16(0, true), v.getInt16(2, true)]).toEqual([32767, -32768])
  })
})
