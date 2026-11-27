// Speech to text on our own server: a small Whisper model run with ONNX on the CPU, so no
// audio leaves the server and no speech key is needed. The model loads once, on first use.
import { env, pipeline } from '@huggingface/transformers'

const MODEL = process.env.WHISPER_MODEL ?? 'Xenova/whisper-base.en'
// The package folder can be read-only in a container; keep downloaded model files in a writable place.
env.cacheDir = process.env.WHISPER_CACHE ?? '/tmp/holdfast-models'

type Asr = (audio: Float32Array, opts?: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>
let asr: Promise<Asr> | null = null

function load(): Promise<Asr> {
  asr ??= pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8' }) as unknown as Promise<Asr>
  return asr
}

/** 16 kHz, 16-bit little-endian mono PCM (what the G2 microphone sends) to text. */
export async function transcribePcm(pcm: Uint8Array): Promise<string> {
  if (pcm.length < 3200) throw new Error('too short to hear anything')
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  const samples = new Float32Array(Math.floor(pcm.byteLength / 2))
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768
  const out = await (await load())(samples)
  const text = Array.isArray(out) ? out.map(o => o.text).join(' ') : out.text
  return text.trim()
}

/** Loads the model ahead of the first request (called at server start). */
export function warmUp() { return load().then(() => undefined) }
