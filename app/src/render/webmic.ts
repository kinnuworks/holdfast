import type { Mic } from '../core/controller'

// The browser preview's microphone, sent to the server exactly like the glasses' audio:
// 16 kHz, 16-bit little-endian mono PCM.
export class WebMic implements Mic {
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private node: ScriptProcessorNode | null = null
  private chunks: Float32Array[] = []

  static available() { return !!navigator.mediaDevices?.getUserMedia }

  async start() {
    this.chunks = []
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    this.ctx = new AudioContext()
    const src = this.ctx.createMediaStreamSource(this.stream)
    this.node = this.ctx.createScriptProcessor(4096, 1, 1)
    this.node.onaudioprocess = e => this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)))
    src.connect(this.node)
    this.node.connect(this.ctx.destination)
  }

  async stop(): Promise<Uint8Array> {
    const rate = this.ctx?.sampleRate ?? 48000
    this.node?.disconnect()
    this.stream?.getTracks().forEach(t => t.stop())
    await this.ctx?.close()
    this.ctx = null
    const total = this.chunks.reduce((n, c) => n + c.length, 0)
    const all = new Float32Array(total)
    let at = 0
    for (const c of this.chunks) { all.set(c, at); at += c.length }
    return toPcm16k(all, rate)
  }
}

/** Resamples to 16 kHz by averaging and packs as 16-bit little-endian. */
export function toPcm16k(samples: Float32Array, rate: number): Uint8Array {
  const ratio = rate / 16000
  const n = Math.floor(samples.length / ratio)
  const out = new DataView(new ArrayBuffer(n * 2))
  for (let i = 0; i < n; i++) {
    const from = Math.floor(i * ratio), to = Math.min(samples.length, Math.floor((i + 1) * ratio))
    let sum = 0
    for (let j = from; j < to; j++) sum += samples[j]
    const v = Math.max(-1, Math.min(1, sum / Math.max(1, to - from)))
    out.setInt16(i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true)
  }
  return new Uint8Array(out.buffer)
}
