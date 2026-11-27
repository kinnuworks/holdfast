import { describe, expect, it } from 'vitest'
import { checkExchangeBase, RateLimit, Slots, tokenMatches } from './guard'

describe('guard', () => {
  it('compares tokens', () => {
    expect(tokenMatches('abc', 'abc')).toBe(true)
    expect(tokenMatches('abd', 'abc')).toBe(false)
    expect(tokenMatches(undefined, 'abc')).toBe(false)
  })
  it('limits calls per window', () => {
    let t = 0
    const rl = new RateLimit(2, 1000, () => t)
    expect([rl.allow('a'), rl.allow('a'), rl.allow('a'), rl.allow('b')]).toEqual([true, true, false, true])
    t = 1000
    expect(rl.allow('a')).toBe(true)
  })
  it('refuses a job when all slots are busy', async () => {
    const slots = new Slots(1)
    let release!: () => void
    const first = slots.run(() => new Promise<string>(r => { release = () => r('done') }))
    expect(await slots.run(async () => 'second')).toBeNull()
    release()
    expect(await first).toBe('done')
  })
  it('only trades on the demo host', () => {
    expect(checkExchangeBase(undefined, {})).toBe('https://demo-fapi.binance.com')
    expect(() => checkExchangeBase('https://fapi.binance.com', {})).toThrow(/refusing/)
    expect(() => checkExchangeBase('https://fapi.binance.com', { ALLOW_LIVE: '1', HOLDFAST_DEMO: '1' })).toThrow(/public demo/)
  })
})
