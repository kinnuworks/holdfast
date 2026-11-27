// Speech to text through Sarvam's REST API. The glasses send raw PCM (16 kHz, 16-bit,
// mono); we wrap it in a WAV header here so the key never leaves the server.

export function pcmToWav(pcm: Uint8Array, sampleRate = 16000): Uint8Array {
  const header = new ArrayBuffer(44)
  const v = new DataView(header)
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE')
  w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  w(36, 'data'); v.setUint32(40, pcm.length, true)
  const out = new Uint8Array(44 + pcm.length)
  out.set(new Uint8Array(header), 0); out.set(pcm, 44)
  return out
}

export async function transcribe(wav: Uint8Array, opts: { key?: string; language?: string } = {}): Promise<string> {
  const key = opts.key ?? process.env.SARVAM_API_KEY
  if (!key) throw new Error('SARVAM_API_KEY is not set')
  const form = new FormData()
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav')
  form.append('model', 'saarika:v2.5')
  form.append('language_code', opts.language ?? 'en-IN')
  const res = await fetch('https://api.sarvam.ai/speech-to-text', { method: 'POST', headers: { 'api-subscription-key': key }, body: form })
  if (!res.ok) throw new Error(`speech-to-text failed: ${res.status} ${(await res.text()).slice(0, 200)}`)
  const body = await res.json() as { transcript?: string }
  if (typeof body.transcript !== 'string') throw new Error('speech-to-text returned no transcript')
  return body.transcript
}
