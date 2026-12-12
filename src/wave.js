// A seekable, pitch-preserving playback source across MediaRecorder formats.
export function encodeWave(channels, frames, rate) {
  const bytes = new ArrayBuffer(44 + frames * 2)
  const data = new DataView(bytes)
  const u16 = (offset, value) => data.setUint16(offset, value, true)
  const u32 = (offset, value) => data.setUint32(offset, value, true)
  const label = (offset, text) =>
    new Uint8Array(bytes, offset, text.length).set(new TextEncoder().encode(text))
  label(0, 'RIFF')
  u32(4, bytes.byteLength - 8)
  label(8, 'WAVEfmt ')
  u32(16, 16)
  u16(20, 1)
  u16(22, 1)
  u32(24, rate)
  u32(28, rate * 2)
  u16(32, 2)
  u16(34, 16)
  label(36, 'data')
  u32(40, frames * 2)
  let silent = true
  for (let i = 0; i < frames; i++) {
    let sample = 0
    for (const channel of channels) sample += channel[i]
    const pcm = Math.max(-32768, Math.min(32767, Math.round((sample * 32768) / channels.length)))
    if (pcm) silent = false
    data.setInt16(44 + i * 2, pcm, true)
  }
  return {
    blob: new Blob([bytes], { type: 'audio/wav' }),
    silent,
    score: silent ? 0 : null,
    seconds: frames / rate,
  }
}
