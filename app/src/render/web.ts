import { DISPLAY_H, DISPLAY_W, type Input, type Screen } from '../core/screen'

// Browser preview of the glasses display: same boxes, drawn green on black at
// 576 x 288, driven by the keyboard or on-screen buttons that stand in for the
// temple touchpad and the R1 ring.
export class WebRenderer {
  private lens: HTMLDivElement

  constructor(root: HTMLElement, private onInputCb: (input: Input) => void = () => {}) {
    root.innerHTML = ''
    this.lens = document.createElement('div')
    this.lens.className = 'lens'
    this.lens.setAttribute('role', 'img')
    this.lens.setAttribute('aria-label', 'Glasses display preview')
    Object.assign(this.lens.style, { width: `${DISPLAY_W}px`, height: `${DISPLAY_H}px` })
    const controls = document.createElement('div')
    controls.className = 'controls'
    const buttons: [string, Input['kind']][] = [['Up', 'up'], ['Tap', 'tap'], ['Down', 'down'], ['Double tap', 'double'], ['Hold', 'long']]
    for (const [label, kind] of buttons) {
      const btn = document.createElement('button')
      btn.textContent = label
      btn.addEventListener('click', () => this.onInputCb({ kind, source: 'keyboard' }))
      controls.append(btn)
    }
    root.append(this.lens, controls)
    window.addEventListener('keydown', e => {
      const map: Record<string, Input['kind']> = { Enter: 'tap', ' ': 'tap', ArrowUp: 'up', ArrowDown: 'down', Escape: 'double', h: 'long' }
      const kind = map[e.key]
      if (kind) { e.preventDefault(); this.onInputCb({ kind, source: 'keyboard' }) }
    })
  }

  setInputHandler(cb: (input: Input) => void) { this.onInputCb = cb }

  render(screen: Screen) {
    this.lens.innerHTML = ''
    for (const b of screen.boxes) {
      const el = document.createElement('div')
      el.className = 'box'
      el.dataset.name = b.name
      Object.assign(el.style, {
        left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`,
        opacity: String(0.35 + 0.1625 * (b.brightness ?? 4)),
        border: b.border ? `${b.border}px solid currentColor` : 'none',
      })
      el.textContent = b.text
      this.lens.append(el)
    }
  }
}
