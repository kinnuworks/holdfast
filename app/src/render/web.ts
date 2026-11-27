import { render as cardFor } from '../core/cards'
import { FIXTURES } from '../core/fixtures'
import { DISPLAY_H, DISPLAY_W, type Input, type Screen } from '../core/screen'
import '../styles/design/base.css'
import '../styles/page.css'
import '../styles/fonts.css'
import '../styles/design/theme.css'

// Browser preview of the glasses display: same boxes, drawn green on black at
// 576 x 288 (scaled to fit), driven by the keyboard or on-screen keys that stand
// in for the temple touchpad and the R1 ring. The page around the lens says what
// the product is and what is real.

type Step = -1 | 0 | 1 | 2 | 3 | 4 | 5

/** Which part of the loop a screen belongs to, read from its head line. */
function stepOf(screen: Screen): Step {
  const head = screen.boxes[0]?.text ?? ''
  if (/^(IN \d+ MIN|NEXT |NOW |NO MEETING)/.test(head)) return 0
  if (/^(LISTENING|WORKING IT OUT)/.test(head)) return 1
  if (/^(YOUR PLAN|NOT PLACED)/.test(head)) return 2
  if (/^ON BINANCE/.test(head)) return 3
  if (/LIQ IN|of liquidation|HALF CLOSED/.test(head)) return 4
  if (/^WHILE AWAY/.test(head)) return 5
  return -1
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

const COPY = {
  name: 'Holdfast',
  hint: 'The keys stand in for the R1 ring and the temple touchpad. Press and hold "Hold to speak", say your cap, then let go. On a keyboard: H, Enter, ↓.',
  ids: 'On Binance. Order IDs on the demo exchange:',
  why: 'It needs the glasses because the moment comes in a corridor on the way into a room, where you can\'t stop to unlock a phone and open an exchange app.',
}

const ICON = {
  tap: '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>',
  hold: '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  down: '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15M6 13l6 6 6-6"/></svg>',
  up: '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5M6 11l6-6 6 6"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/></svg>',
  anchor: '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5.5" r="2"/><path d="M12 7.5V21M8 11h8M4.5 13.5a7.5 7.5 0 0 0 15 0"/></svg>',
}

/** Illustrative cards from the fixtures, for the sections below the first screen. */
const mini = (kind: string) => `<div class="mini" data-mini="${kind}"></div>`
const CODE = 'https://github.com/kinnuworks/holdfast'

// The page, built on Cora's system: one continuous painting from sky down to a harbour,
// a light serif for headings, white product cards and outlined pill buttons floating on it.
const PAGE = `
<div class="scene">
  <header class="sky" id="top">
    <div class="top">
      <a class="stamp" href="#top"><span>${COPY.name}</span></a>
      <nav class="pills" aria-label="Page"><a class="pill" href="#how">How it works</a><a class="pill pill--solid" href="${CODE}">Code</a></nav>
    </div>
    <div class="hero">
      <h1>Five minutes before a meeting.<br>Which trade has no stop?</h1>
      <p class="hero__sub">Your G2 glasses show it. Hold the ring, say your cap, tap once.</p>
      <p class="hero__why">${COPY.why}</p>
      <div class="hero__act" data-slot="hold"></div>
    </div>
    <div class="window">
      <div class="window__inner">
        <p class="window__title">What your glasses show now</p>
        <div class="window__stage" data-slot="device"></div>
        <aside class="receipt" aria-label="Keys and what is real">
          <p class="receipt__head">The other two gestures</p>
          <div data-slot="keys"></div>
          <p class="receipt__note" data-slot="note"></p>
          <div data-slot="ids"></div>
        </aside>
      </div>
    </div>
  </header>

  <section class="band" aria-label="Why it matters">
    <figure class="source"><blockquote>Liquidation <q>executed 7 seconds before I received the 80% margin warning</q></blockquote><figcaption>A Binance user, <a href="https://www.trustpilot.com/review/binance.com?search=alert">Trustpilot, 15 Aug 2025</a></figcaption></figure>
    <figure class="source"><blockquote>Margin call and liquidation notices <q>cannot guarantee timely delivery</q></blockquote><figcaption><a href="https://www.binance.com/en-AE/support/faq/360033525271">Binance futures FAQ</a></figcaption></figure>
    <figure class="source"><blockquote>More than $19B liquidated in about 24 hours on 10 Oct 2025</blockquote><figcaption><a href="https://www.galaxy.com/insights/research/cryptos-flash-crash-liquidation-binance-adl-auto-deleveraging">Galaxy Research, 15 Oct 2025</a></figcaption></figure>
  </section>

  <div class="mid">
  <section class="feature">
    <div class="feature__text"><h2>The card, five minutes before</h2><p>Who you're meeting, and which trade has no stop. Positions without a stop come first.</p><a class="ghost" href="#top">Try it on the live card ${ICON.up}</a></div>
    <div class="feature__card">${mini('idle')}</div>
  </section>
  <section class="feature">
    <div class="feature__text"><h2>One spoken cap</h2><p>Hold the ring and say it. The glasses read back each stop and what it would cost. A plain parser reads the number: no AI model decides anything about money.</p></div>
    <div class="feature__card">${mini('readback')}</div>
  </section>
  <section class="feature">
    <div class="feature__text"><h2>One tap, on Binance</h2><p>Close-only stops on the mark price, never past liquidation, resting on the exchange. They keep working if the glasses or the phone die.</p></div>
    <div class="feature__card">${mini('armed')}</div>
  </section>

  <section class="quiet">
    <h2>Quiet in the meeting</h2>
    <p>The glasses interrupt only when a position would reach its liquidation price within ten minutes at the current pace. That card has one action: close half.</p>
    <div class="quiet__card">${mini('warning')}</div>
  </section>
  </div>

  <div class="land">
    <section class="how" id="how">
      <h2>How it works</h2>
      <div class="how__cards">
        <article class="how__card"><div class="how__art">${ICON.calendar}</div><h3>Your meeting and your positions</h3><p>The server reads your next meeting from a private calendar link, and your open positions and resting stops from Binance USDⓈ-M futures.</p></article>
        <article class="how__card"><div class="how__art">${ICON.hold}</div><h3>Your words, read on our server</h3><p>A small speech model on our own server turns the glasses' audio into text, so no audio goes to a third party.</p></article>
        <article class="how__card"><div class="how__art">${ICON.anchor}</div><h3>Stops held by the exchange</h3><p>The cap is split across your positions in proportion to their size, rounded so rounding never adds loss, and placed on Binance's own order service.</p></article>
      </div>
      <a class="ghost ghost--center" href="#top">Try it on the live card ${ICON.up}</a>
    </section>
    <section class="real" id="real">
      <h2>What's real</h2>
      <ul>
        <li>Stops placed here are real orders on Binance's demo exchange, with demo money.</li>
        <li>The meeting comes from a sample calendar.</li>
        <li>The cards are the same boxes the glasses draw, at 576 × 288.</li>
        <li>Cards below the live one use illustrative data.</li>
      </ul>
      <p class="real__hint" data-slot="hint"></p>
    </section>
    <footer class="foot"><span>${COPY.name}, for Even G2 and the R1 ring</span><a href="${CODE}">Code</a></footer>
  </div>
</div>`

/** Draws a screen's boxes into a lens element. */
function draw(lens: HTMLElement, screen: Screen) {
  lens.innerHTML = ''
  for (const b of screen.boxes) {
    const el = document.createElement('div')
    el.className = 'box'
    el.dataset.name = b.name
    el.dataset.brightness = String(b.brightness ?? 4)
    // Borders take one of 16 greys of green, like the display; 5 is the bridge default.
    const edge = `rgb(61 255 110 / ${Math.max(0.3, (b.borderColor ?? 5) / 15).toFixed(2)})`
    Object.assign(el.style, {
      left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`,
      padding: `${b.pad ?? 4}px`, borderRadius: `${b.radius ?? 0}px`,
      border: b.border ? `${b.border}px solid ${edge}` : 'none',
    })
    el.textContent = b.text
    lens.append(el)
  }
}

/** A lens inside a fit box that scales it to the width its parent gives it. */
function makeLens(label: string): { fit: HTMLDivElement; lens: HTMLDivElement } {
  const lens = document.createElement('div')
  lens.className = 'lens'
  lens.setAttribute('role', 'img')
  lens.setAttribute('aria-label', label)
  Object.assign(lens.style, { width: `${DISPLAY_W}px`, height: `${DISPLAY_H}px` })
  const fit = document.createElement('div')
  fit.className = 'lens-fit'
  fit.append(lens)
  return { fit, lens }
}

function keepFitted(fit: HTMLElement) {
  const box = fit.parentElement!
  const apply = () => {
    const cs = getComputedStyle(box)
    const max = Number(cs.getPropertyValue('--lens-max')) || 1.5
    const inner = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    fit.style.setProperty('--s', String(Math.max(0.2, Math.min(max, inner / DISPLAY_W))))
  }
  new ResizeObserver(apply).observe(box)
  apply()
}

export class WebRenderer {
  private lens: HTMLDivElement
  private note: HTMLElement | null
  private ids: HTMLElement | null
  private shell: HTMLElement

  constructor(root: HTMLElement, private onInputCb: (input: Input) => void = () => {}) {
    root.innerHTML = ''
    this.shell = document.createElement('div')
    this.shell.className = 'hf'
    this.shell.innerHTML = PAGE
    root.append(this.shell)
    const slot = (name: string) => this.shell.querySelector<HTMLElement>(`[data-slot="${name}"]`)

    const { fit, lens } = makeLens('Glasses display preview')
    this.lens = lens
    const screen = document.createElement('div')
    screen.className = 'hf-screen'
    screen.append(fit)
    slot('device')!.append(screen)
    keepFitted(fit)

    // Keys that stand in for the ring and the temple.
    const send = (kind: Input['kind']) => this.onInputCb({ kind, source: 'keyboard' })
    const key = (name: string, hint: string, icon: string, cls: string) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = `hf-key ${cls}`
      b.innerHTML = `<span class="hf-key__icon">${icon}</span><span class="hf-key__name">${name}</span><kbd class="hf-key__hint">${hint}</kbd>`
      return b
    }
    const tap = key('Tap', 'Enter', ICON.tap, 'hf-key--tap')
    tap.addEventListener('click', () => send('tap'))
    // Hold works like the ring: press to start listening, release to finish.
    const hold = key('Hold to speak', 'H', ICON.hold, 'hf-key--hold')
    let held = false
    hold.addEventListener('pointerdown', e => { e.preventDefault(); held = true; hold.classList.add('held'); send('long') })
    const release = () => { if (!held) return; held = false; hold.classList.remove('held'); send('long-release') }
    hold.addEventListener('pointerup', release)
    hold.addEventListener('pointerleave', release)
    const down = key('Swipe down', '↓', ICON.down, 'hf-key--down')
    down.addEventListener('click', () => send('down'))
    const keys = document.createElement('div')
    keys.className = 'hf-keys'
    const holdSlot = slot('hold')
    if (holdSlot) { holdSlot.append(hold); keys.append(tap, down) } else keys.append(hold, tap, down)
    slot('keys')!.append(keys)

    this.note = slot('note')
    this.ids = slot('ids')
    this.ids?.classList.add('hf-ids')
    const hint = slot('hint')
    if (hint) hint.textContent = COPY.hint

    // Illustrative cards in the sections below the first screen.
    for (const el of this.shell.querySelectorAll<HTMLElement>('[data-mini]')) {
      const view = FIXTURES[el.dataset.mini!]
      if (!view) continue
      const m = makeLens('Glasses card with illustrative data')
      draw(m.lens, cardFor(view))
      el.append(m.fit)
      keepFitted(m.fit)
    }

    window.addEventListener('keydown', e => {
      if (e.repeat) return
      const map: Record<string, Input['kind']> = { Enter: 'tap', ' ': 'tap', ArrowUp: 'up', ArrowDown: 'down', Escape: 'double', h: 'long' }
      const kind = map[e.key]
      // Enter or Space on a focused button presses that button, not the lens.
      if (kind && !(e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' '))) { e.preventDefault(); this.onInputCb({ kind, source: 'keyboard' }) }
    })
    window.addEventListener('keyup', e => { if (e.key === 'h') this.onInputCb({ kind: 'long-release', source: 'keyboard' }) })
  }

  setInputHandler(cb: (input: Input) => void) { this.onInputCb = cb }

  setNote(text: string) { if (this.note) this.note.textContent = text }

  render(screen: Screen) {
    draw(this.lens, screen)
    const step = stepOf(screen)
    this.shell.dataset.step = String(step)
    // Order IDs the exchange just returned, read from the card that shows them.
    const all = screen.boxes.map(b => b.text).join('\n')
    const ids = step === 3 || /HALF CLOSED/.test(screen.boxes[0]?.text ?? '') ? [...all.matchAll(/#(\d{6,})/g)].map(m => m[1]) : []
    if (ids.length) {
      if (this.ids) this.ids.innerHTML = `<span class="hf-ids__label">${COPY.ids}</span>${ids.map(id => `<code>${esc(id)}</code>`).join('')}`
      this.shell.dataset.placed = ''
    }
  }
}
