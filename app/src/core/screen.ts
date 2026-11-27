// What the glasses show, independent of where it is drawn: the Even Hub bridge
// on G2 (and in the simulator) or the browser preview at /try.

export const DISPLAY_W = 576
export const DISPLAY_H = 288

export type Box = {
  id: number
  name: string
  x: number
  y: number
  w: number
  h: number
  text: string
  /** 0-4; 4 is the device default and brightest. */
  brightness?: number
  border?: number
  /** Exactly one box per screen takes input. */
  capture?: boolean
}

export type Screen = { boxes: Box[] }

export type InputKind = 'tap' | 'double' | 'up' | 'down' | 'long' | 'long-release'
export type InputSource = 'ring' | 'temple-right' | 'temple-left' | 'keyboard' | 'unknown'
export type Input = { kind: InputKind; source: InputSource }

/** Same boxes in the same places: only text or brightness changed. */
export function sameLayout(a: Screen | null, b: Screen): boolean {
  if (!a || a.boxes.length !== b.boxes.length) return false
  return a.boxes.every((box, i) => {
    const o = b.boxes[i]
    return box.id === o.id && box.name === o.name && box.x === o.x && box.y === o.y &&
      box.w === o.w && box.h === o.h && (box.border ?? 0) === (o.border ?? 0) &&
      !!box.capture === !!o.capture && (box.brightness ?? 4) === (o.brightness ?? 4)
  })
}

export function validate(screen: Screen): string[] {
  const errs: string[] = []
  if (screen.boxes.length === 0) errs.push('no boxes')
  if (screen.boxes.length > 8) errs.push('more than 8 text boxes')
  if (screen.boxes.filter(b => b.capture).length !== 1) errs.push('exactly one box must capture input')
  const ids = new Set<number>()
  for (const b of screen.boxes) {
    if (ids.has(b.id)) errs.push(`duplicate id ${b.id}`)
    ids.add(b.id)
    if (b.x < 0 || b.y < 0 || b.x + b.w > DISPLAY_W || b.y + b.h > DISPLAY_H) errs.push(`box ${b.name} is off the display`)
    if (b.brightness !== undefined && (b.brightness < 0 || b.brightness > 4)) errs.push(`box ${b.name} brightness out of range`)
  }
  return errs
}
