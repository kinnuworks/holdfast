import { describe, expect, it } from 'vitest'
import { sameLayout, validate, type Screen } from './screen'
import { render } from './cards'

const one = (text: string): Screen => ({ boxes: [{ id: 1, name: 'main', x: 0, y: 0, w: 576, h: 288, text, capture: true }] })

describe('screen', () => {
  it('accepts a rendered card', () => { expect(validate(render({ kind: 'loading' }))).toEqual([]) })
  it('rejects a box off the display', () => {
    expect(validate({ boxes: [{ id: 1, name: 'a', x: 0, y: 0, w: 600, h: 10, text: '', capture: true }] })).toContain('box a is off the display')
  })
  it('needs exactly one input box', () => {
    expect(validate({ boxes: [{ id: 1, name: 'a', x: 0, y: 0, w: 10, h: 10, text: '' }] })).toContain('exactly one box must capture input')
  })
  it('treats a text change as the same layout', () => { expect(sameLayout(one('a'), one('b'))).toBe(true) })
  it('treats a moved box as a new layout', () => {
    const moved = one('a'); moved.boxes[0] = { ...moved.boxes[0], y: 10, h: 278 }
    expect(sameLayout(one('a'), moved)).toBe(false)
  })
})
