// Speech to text on our own server: a small Whisper model run with ONNX on the CPU, so no
// audio leaves the server and no speech key is needed. The model loads once, on first use.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { env, pipeline } from '@huggingface/transformers'

const MODEL = 'Xenova/whisper-base.en'
// scripts/fetch-model.mjs puts the model in server/models at build time; load it from there only.
const MODELS = join(dirname(fileURLToPath(import.meta.url)), '..', 'models')
env.localModelPath = MODELS
env.allowRemoteModels = false
if (!existsSync(join(MODELS, MODEL, 'onnx'))) console.error(`speech model files missing in ${MODELS}: run node scripts/fetch-model.mjs`)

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
  const speech = trimSilence(samples)
  if (speech.length < 1600) throw new Error('heard only silence')
  const out = await (await load())(speech)
  const text = Array.isArray(out) ? out.map(o => o.text).join(' ') : out.text
  return text.trim()
}

/** Loads the model ahead of the first request (called at server start). */
export function warmUp() { return load().then(() => undefined) }

/** Drops silence before the first and after the last sound (20 ms frames, keeps 0.2 s either side),
 *  so a press-and-hold that starts or ends quiet doesn't make the model chew through silence. */
export function trimSilence(samples: Float32Array, rate = 16000, threshold = 0.01): Float32Array {
  const frame = Math.round(rate * 0.02)
  const loud: number[] = []
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let sum = 0
    for (let j = i; j < i + frame; j++) sum += samples[j] * samples[j]
    if (Math.sqrt(sum / frame) > threshold) loud.push(i)
  }
  if (!loud.length) return new Float32Array(0)
  const pad = Math.round(rate * 0.2)
  return samples.subarray(Math.max(0, loud[0] - pad), Math.min(samples.length, loud[loud.length - 1] + frame + pad))
}
