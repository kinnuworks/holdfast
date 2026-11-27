import {
  CreateStartUpPageContainer,
  EventSourceType,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import { sameLayout, type Input, type InputKind, type InputSource, type Screen } from '../core/screen'

function toProps(screen: Screen): TextContainerProperty[] {
  return screen.boxes.map(b => new TextContainerProperty({
    xPosition: b.x, yPosition: b.y, width: b.w, height: b.h,
    borderWidth: b.border ?? 0, borderColor: b.borderColor ?? 5, borderRadius: b.radius ?? 0, paddingLength: b.pad ?? 4,
    containerID: b.id, containerName: b.name, content: b.text,
    isEventCapture: b.capture ? 1 : 0,
    ...(b.brightness !== undefined ? { textColor: b.brightness } : {}),
  }))
}

// CLICK_EVENT is 0 and protobuf drops zero values, so a tap arrives with eventType
// undefined. Resolve the default only inside an envelope that exists.
function typeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

const KIND: Partial<Record<OsEventTypeList, InputKind>> = {
  [OsEventTypeList.CLICK_EVENT]: 'tap',
  [OsEventTypeList.DOUBLE_CLICK_EVENT]: 'double',
  [OsEventTypeList.SCROLL_TOP_EVENT]: 'up',
  [OsEventTypeList.SCROLL_BOTTOM_EVENT]: 'down',
  [OsEventTypeList.LONG_PRESS_EVENT]: 'long',
  [OsEventTypeList.LONG_PRESS_RELEASE_EVENT]: 'long-release',
}

function sourceOf(event: EvenHubEvent): InputSource {
  const s = (event.sysEvent as { eventSource?: EventSourceType } | undefined)?.eventSource
    ?? (event.textEvent as { eventSource?: EventSourceType } | undefined)?.eventSource
  if (s === EventSourceType.TOUCH_EVENT_FROM_RING) return 'ring'
  if (s === EventSourceType.TOUCH_EVENT_FROM_GLASSES_R) return 'temple-right'
  if (s === EventSourceType.TOUCH_EVENT_FROM_GLASSES_L) return 'temple-left'
  return 'unknown'
}

export class BridgeRenderer {
  private shown: Screen | null = null
  private created = false
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private bridge: EvenAppBridge) {}

  /** Writes go through one queue: the Bluetooth render path is slow and ordered. */
  render(screen: Screen): Promise<unknown> {
    const next = screen
    this.queue = this.queue.then(() => this.write(next)).catch(err => console.error('render failed', err))
    return this.queue
  }

  private async write(screen: Screen) {
    const props = toProps(screen)
    if (!this.created) {
      const r = await this.bridge.createStartUpPageContainer(new CreateStartUpPageContainer({ containerTotalNum: props.length, textObject: props }))
      if (r !== 0) throw new Error(`createStartUpPageContainer returned ${r}`)
      this.created = true
    } else if (!sameLayout(this.shown, screen)) {
      const ok = await this.bridge.rebuildPageContainer(new RebuildPageContainer({ containerTotalNum: props.length, textObject: props }))
      if (!ok) throw new Error('rebuildPageContainer failed')
    } else {
      for (const [i, b] of screen.boxes.entries()) {
        if (this.shown!.boxes[i].text === b.text) continue
        await this.bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: b.id, containerName: b.name, content: b.text }))
      }
    }
    this.shown = screen
  }

  onInput(handler: (input: Input) => void, onExit: () => void): () => void {
    return this.bridge.onEvenHubEvent(event => {
      const t = typeOf(event.sysEvent) ?? typeOf(event.textEvent)
      if (t === null) return
      if (t === OsEventTypeList.SYSTEM_EXIT_EVENT || t === OsEventTypeList.ABNORMAL_EXIT_EVENT) { onExit(); return }
      const kind = KIND[t]
      if (kind) handler({ kind, source: sourceOf(event) })
    })
  }

  exit() { return this.bridge.shutDownPageContainer(1) }
}
