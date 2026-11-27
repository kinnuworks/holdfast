import { describe, expect, it } from 'vitest'
import { Alerts, parseAlert } from './alerts'

describe('spoken price alerts', () => {
  it.each([
    ['Tell me if ETH drops below sixteen hundred.', { symbol: 'ETHUSDT', direction: 'below', price: 1600 }],
    ['Alert me when bitcoin goes above 64 thousand', { symbol: 'BTCUSDT', direction: 'above', price: 64000 }],
    ['Warn me if sol falls under 180', { symbol: 'SOLUSDT', direction: 'below', price: 180 }],
    ['let me know if ethereum breaks above 1,750', { symbol: 'ETHUSDT', direction: 'above', price: 1750 }],
  ])('reads %s', (said, want) => { expect(parseAlert(said)).toEqual(want) })
  it('is not an alert when nobody asked to be told', () => {
    expect(parseAlert('cap my loss at one hundred')).toBeNull()
  })
  it('asks again instead of guessing the price or the coin', () => {
    expect(parseAlert('tell me if it drops a lot')).toHaveProperty('error')
    expect(parseAlert('alert me if ETH drops below minus 5')).toHaveProperty('error')
  })
  it('fires once when the mark crosses, then forgets it', () => {
    const a = new Alerts()
    a.add({ symbol: 'ETHUSDT', direction: 'below', price: 1600 })
    expect(a.check({ ETHUSDT: 1650 })).toEqual([])
    expect(a.check({ ETHUSDT: 1599 }).map(f => f.price)).toEqual([1600])
    expect(a.check({ ETHUSDT: 1590 })).toEqual([])
  })
  it('a new alert on the same coin and side replaces the old one', () => {
    const a = new Alerts()
    a.add({ symbol: 'ETHUSDT', direction: 'below', price: 1600 })
    a.add({ symbol: 'ETHUSDT', direction: 'below', price: 1580 })
    expect(a.all().map(x => x.price)).toEqual([1580])
  })
})

describe('misheard prices', () => {
  it('refuses a price with stray words instead of guessing', () => {
    expect(parseAlert('tell me if eth drops below 1660 sec')).toHaveProperty('error')
  })
  it('still reads clean amounts', () => {
    expect(parseAlert('tell me if eth drops below $1,670')).toEqual({ symbol: 'ETHUSDT', direction: 'below', price: 1670 })
    expect(parseAlert('tell me if eth drops below sixteen seventy dollars')).toEqual({ symbol: 'ETHUSDT', direction: 'below', price: 1670 })
  })
})
