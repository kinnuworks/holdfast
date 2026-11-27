// Fetches the speech model (Whisper base.en, 8-bit ONNX, about 77 MB) into server/models at
// build time, pinned to one revision and checked file by file, so the server loads a known model
// from disk and never downloads at runtime.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const MODEL = 'Xenova/whisper-base.en'
const REVISION = '95bf40a508535962c6483ead40270b2e32267508'
const FILES = [
  ['config.json', '5c390f2c6ba84ddeb7e362cd8b2123832911407850174e64d7081ccc36df2d64'],
  ['generation_config.json', '1e57ed56ad1bd7f08a49ece7fe7daada674573805a35f8bdbbe68380aab5b1ee'],
  ['preprocessor_config.json', 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
  ['tokenizer.json', 'c6ee8f089220a5b1188f6426456772572671c6141ae007eecb83c6a8349f5deb'],
  ['tokenizer_config.json', 'e082c1ad251541bf277967a703252cddd4bb37a71a43737e03d050c22ec08238'],
  ['onnx/encoder_model_quantized.onnx', 'd0d4e59e2842617b39787cece73d7e8f76f99b1697d3386c0e682eca2269f4a1'],
  ['onnx/decoder_model_merged_quantized.onnx', 'a25afc5858a20aabb7652cb2d555996ebe10691a69bbdb423d5073d52f060325'],
]
const root = join(dirname(new URL(import.meta.url).pathname), '..', 'server', 'models', MODEL)

async function sha256(path) {
  const h = createHash('sha256')
  await pipeline(createReadStream(path), h)
  return h.digest('hex')
}

for (const [f, want] of FILES) {
  const dest = join(root, f)
  if (existsSync(dest) && (await sha256(dest)) === want) continue
  mkdirSync(dirname(dest), { recursive: true })
  const res = await fetch(`https://huggingface.co/${MODEL}/resolve/${REVISION}/${f}`)
  if (!res.ok || !res.body) throw new Error(`fetch-model: ${f} returned ${res.status}`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest))
  const got = await sha256(dest)
  if (got !== want) { rmSync(dest); throw new Error(`fetch-model: ${f} hash ${got} doesn't match the pinned ${want}`) }
  console.log(`fetch-model: ${f} ok`)
}
console.log(`fetch-model: ${MODEL}@${REVISION.slice(0, 7)} ready and verified in server/models`)
