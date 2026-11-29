import { describe, expect, it } from 'vitest'
import { buildPlan, MIN_STOP_DISTANCE, type Position } from './plan'
import { parseAmount, parseSpokenPlan } from './parse'
import { liquidationWarning } from './warn'

const eth: Position = { symbol: 'ETHUSDT', side: 1, qty: 2, mark: 3640, liq: 3412, tickSize: 0.01 }
const btc: Position = { symbol: 'BTCUSDT', side: 1, qty: 0.1, mark: 92220, liq: 83500, tickSize: 0.1, existingStop: 91200 }
const solShort: Position = { symbol: 'SOLUSDT', side: -1, qty: 40, mark: 180, liq: 197, tickSize: 0.01 }

describe('buildPlan', () => {
  it('never risks more than the cap if every stop fills', () => {
    for (const cap of [150, 300, 500, 1000]) {
      const plan = buildPlan([eth, btc, solShort], cap)
      if (plan.ok) expect(plan.totalLoss).toBeLessThanOrEqual(cap)
    }
  })
  it('keeps an existing stop and counts its loss', () => {
    const plan = buildPlan([eth, btc], 300)
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    const keep = plan.lines.find(l => l.symbol === 'BTCUSDT')!
    expect(keep.action).toBe('keep')
    expect(keep.lossAtStop).toBeCloseTo(102, 0)
    const place = plan.lines.find(l => l.symbol === 'ETHUSDT')!
    expect(place.action).toBe('place')
    expect(place.stop).toBeLessThan(eth.mark)
    expect(plan.totalLoss).toBeLessThanOrEqual(300)
  })
  it('puts a short position stop above the mark', () => {
    const plan = buildPlan([solShort], 200)
    expect(plan.ok && plan.lines[0].stop).toBeGreaterThan(solShort.mark)
  })
  it('never places a stop past the liquidation price', () => {
    const plan = buildPlan([eth], 100000)
    expect(plan.ok).toBe(true)
    if (plan.ok) expect(plan.lines[0].stop).toBeGreaterThan(eth.liq)
    if (plan.ok) expect(plan.lines[0].nearLiquidation).toBe(true)
  })
  it('refuses a cap so tight the stop would sit on the price', () => {
    const plan = buildPlan([eth], 1)
    expect(plan.ok).toBe(false)
    expect(MIN_STOP_DISTANCE).toBeGreaterThan(0)
  })
  it('refuses when existing stops already exceed the cap', () => {
    const plan = buildPlan([btc, eth], 50)
    expect(plan.ok).toBe(false)
  })
  it('rounds stops to the tick size', () => {
    const plan = buildPlan([eth], 300)
    if (plan.ok) expect(Math.abs(plan.lines[0].stop * 100 - Math.round(plan.lines[0].stop * 100))).toBeLessThan(1e-6)
  })
})

describe('spoken plan', () => {
  it.each([
    ['Cap my loss at three hundred.', 300],
    ['cap the loss at 300 dollars', 300],
    ['limit my loss to two hundred and fifty', 250],
    ["don't lose more than five hundred", 500],
    ['max loss 1,200', 1200],
    ['risk no more than 1.5k', 1500],
    ['Cat My Loss at 300', 300],
    ['Limit my loss to $250.', 250],
    ["Don't lose more than 1500.", 1500],
  ])('reads %s', (said, cap) => { expect(parseSpokenPlan(said)).toEqual({ cap }) })
  it('says what it missed instead of guessing', () => {
    expect(parseSpokenPlan('what is the weather')).toHaveProperty('error')
  })
  it('reads number words', () => {
    expect(parseAmount('twenty four hundred')).toBe(2400)
    expect(parseAmount('two thousand five hundred')).toBe(2500)
  })
})

describe('liquidation warning', () => {
  it('warns when the pace reaches liquidation within ten minutes', () => {
    // long, liq 3,412; falling 20 a minute from 3,600 -> about 8 minutes left at 3,500
    const w = liquidationWarning(1, 3412, [3600, 3580, 3560, 3540, 3520, 3500])
    expect(w?.minutes).toBe(4)
  })
  it('stays quiet when price drifts away from liquidation', () => {
    expect(liquidationWarning(1, 3412, [3600, 3605, 3610, 3615, 3620, 3625])).toBeNull()
  })
  it('warns inside 1% of liquidation even with no pace', () => {
    expect(liquidationWarning(1, 3412, [3440, 3440, 3440, 3440, 3440, 3440])).not.toBeNull()
  })
  it('handles shorts', () => {
    expect(liquidationWarning(-1, 197, [180, 182, 184, 186, 188, 190])?.minutes).toBe(4)
  })
})

describe('amounts it must not guess (bug check, 2026-11-27)', () => {
  it.each([
    ['cap my loss at three million', 3_000_000],
    ['cap my loss at 3 million', 3_000_000],
  ])('reads %s', (said, cap) => { expect(parseSpokenPlan(said)).toEqual({ cap }) })
  it.each(['cap my loss at minus 300', 'cap my loss at -50', 'cap my loss at fifty cents', 'cap my loss at 5 percent', 'cap my loss at 1e9'])('refuses %s', said => {
    expect(parseSpokenPlan(said)).toHaveProperty('error')
  })
  it('skips an empty position and refuses an infinite cap', () => {
    expect(buildPlan([{ ...eth, qty: 0 }], 300).ok).toBe(false)
    expect(buildPlan([eth], Infinity).ok).toBe(false)
  })
})

describe('prices said in pairs', () => {
  it.each([
    ['sixteen seventy', 1670], ['sixteen sixty six', 1666], ['one fifty', 150], ['twenty five', 25],
    ['three hundred', 300], ['two hundred and fifty', 250], ['twenty four hundred', 2400], ['seventy five', 75],
  ])('%s', (said, n) => { expect(parseAmount(said)).toBe(n) })
})

describe('misreads from bug check 2 (Field watch, 6590a56): read right or refused', () => {
  it.each([
    ['cap my loss at ten k', 10_000],
    ['cap my loss at 10 k', 10_000],
    ['cap my loss at three hundred please', 300],
    ['cap my loss at two hundred dollars for this meeting', 200],
  ])('reads %s', (said, cap) => { expect(parseSpokenPlan(said)).toEqual({ cap }) })
  it.each([
    'cap my loss at one point five thousand',
    'cap my loss at one two three',
    'do not cap my loss at one hundred',
    "don't cap my loss at one hundred",
    'cap my loss at one hundred or two hundred',
    'cap my loss at 100 200',
    'cap my loss at one hundred on each position',
    'cap my loss at sixteen five',
  ])('refuses %s', said => { expect(parseSpokenPlan(said)).toHaveProperty('error') })
  it('parseAmount refuses a run of single numbers', () => {
    expect(parseAmount('one two three')).toBeNull()
    expect(parseAmount('ten k')).toBe(10_000)
  })
})

describe('cap safety (hostile review, 2026-11-29)', () => {
  it('refuses when existing stops already risk more than the cap, even with every position stopped', () => {
    const plan = buildPlan([btc], 50)
    expect(plan.ok).toBe(false)
    if (!plan.ok) expect(plan.reason).toMatch(/already risk \$102/)
  })
  it('says every position already has a stop instead of offering a plan that places nothing', () => {
    const plan = buildPlan([btc], 300)
    expect(plan.ok).toBe(false)
    if (!plan.ok) expect(plan.reason).toMatch(/already has a stop/)
  })
})

describe('bug check 3: numbers that only look like amounts', () => {
  it.each(['cap my loss at 1,00', 'cap my loss at 10,0000', 'cap my loss at 100000000000000000000000'])('refuses %s', said => {
    expect(parseSpokenPlan(said)).toHaveProperty('error')
  })
  it('still reads thousands separators', () => {
    expect(parseSpokenPlan('cap my loss at 1,200')).toEqual({ cap: 1200 })
    expect(parseSpokenPlan('cap my loss at $12,500')).toEqual({ cap: 12500 })
  })
})
