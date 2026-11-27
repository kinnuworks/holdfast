// Fetches the speech model (Whisper base.en, 8-bit ONNX, about 77 MB) into server/models at
// build time, so the server loads it from disk and never downloads at runtime.
import { createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const MODEL = 'Xenova/whisper-base.en'
const FILES = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']
const root = join(dirname(new URL(import.meta.url).pathname), '..', 'server', 'models', MODEL)

for (const f of FILES) {
  const dest = join(root, f)
  if (existsSync(dest) && statSync(dest).size > 0) continue
  mkdirSync(dirname(dest), { recursive: true })
  const res = await fetch(`https://huggingface.co/${MODEL}/resolve/main/${f}`)
  if (!res.ok || !res.body) throw new Error(`fetch-model: ${f} returned ${res.status}`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest))
  console.log(`fetch-model: ${f} ${statSync(dest).size} bytes`)
}
console.log(`fetch-model: ${MODEL} ready in server/models`)
