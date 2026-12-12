import FFT from 'fft.js'

// 16 kHz mono, 25 ms Hann window, 10 ms stride. Keep the same transform in
// model training and browser inference, including the zero-padded 512-point FFT.
const fft = new FFT(512)
const windowFn = Float32Array.from({ length: 400 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / 200))
const freqs = Float64Array.from({ length: 82 }, (_, i) => {
  const mel = (i * (15 + (Math.log(8) / Math.log(6.4)) * 27)) / 81
  return mel < 15 ? (200 * mel) / 3 : 1000 * Math.exp(((mel - 15) * Math.log(6.4)) / 27)
})
const filters = Array.from({ length: 80 }, (_, i) => {
  const [lo, center, hi] = freqs.subarray(i, i + 3)
  const weights = []
  for (let k = Math.ceil((lo * 512) / 16000); (k * 16000) / 512 < hi; k++) {
    const hz = (k * 16000) / 512
    const weight = (Math.min((hz - lo) / (center - lo), (hi - hz) / (hi - center)) * 2) / (hi - lo)
    weights.push([k, weight])
  }
  return weights
})

// Remove only the quiet edges. Internal pauses are part of the rhythm.
export function trim(samples, limit = 576) {
  // A DC offset or low-frequency rumble should not trigger speech onset.
  const audio = new Float32Array(samples.length)
  let low = 0
  for (let i = 0; i < samples.length; i++) {
    low += 0.04 * (samples[i] - low)
    audio[i] = samples[i] - low
  }
  const levels = []
  for (let t = 0; t + 320 <= audio.length; t += 320) {
    let p = 0
    for (let i = t; i < t + 320; i++) p += audio[i] * audio[i]
    levels.push(Math.sqrt(p / 320))
  }
  const sorted = levels.slice().sort((a, b) => a - b)
  const peak =
    sorted[Math.max(Math.floor(0.96 * sorted.length), limit === Infinity ? 0 : sorted.length - 15)]
  if (!peak || peak < 0.0015) return new Float32Array()
  const gate = Math.max(
    0.001,
    peak * 0.18,
    Math.min(peak * 0.4, sorted[Math.floor(0.12 * sorted.length)] * 3),
  )
  // Ignore isolated clicks. Retain 80 ms on either edge for soft consonants.
  function voiced(i, step) {
    let active = 0
    for (let j = 0; j < 7; j++) if (levels[i + j * step] > gate) active++
    return active >= 4
  }
  const start = levels.findIndex((p, i) => p > gate && voiced(i, 1))
  let end = levels.length - 1
  while (end > start && !(levels[end] > gate && voiced(end, -1))) end--
  if (start < 0 || end - start < 7) return new Float32Array()
  // A steady tone or stationary noise floor has practically no modulation.
  const active = levels
    .slice(start, end + 1)
    .filter((x) => x > gate)
    .sort((a, b) => a - b)
  if (active[Math.floor(active.length * 0.15)] > active[Math.floor(active.length * 0.9)] * 0.82)
    return new Float32Array()
  return audio.subarray(Math.max(0, start - 4) * 320, Math.min(end + 5, start + limit) * 320)
}

export function frontend(samples) {
  const size = Math.ceil(samples.length / 320)
  const count = 2 * (size + 30) // 600 ms context after speech
  const mel = new Float32Array(80 * count)
  const energy = new Float32Array(size)
  const wave = new Float32Array(512)
  const spectrum = fft.createComplexArray()
  const power = new Float32Array(257)
  let max = -10
  let peak = 0
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]))
  const gain = 0.8 / Math.max(0.001, peak)
  for (let t = 0; t < count; t++) {
    for (let j = 0; j < 400; j++) wave[j] = (samples[160 * t + j - 200] || 0) * windowFn[j] * gain
    fft.realTransform(spectrum, wave)
    for (let k = 0; k <= 256; k++) power[k] = spectrum[2 * k] ** 2 + spectrum[2 * k + 1] ** 2
    for (let j = 0; j < 80; j++) {
      let v = 0
      for (const [k, w] of filters[j]) v += power[k] * w
      const p = Math.log10(Math.max(1e-10, v))
      max = Math.max(max, p)
      mel[j * count + t] = p
    }
  }
  for (let k = 0; k < mel.length; k++) mel[k] = (Math.max(mel[k], max - 8) + 4) / 4
  for (let i = 0; i < samples.length; i++) energy[Math.floor(i / 320)] += samples[i] ** 2
  const ref = Math.max(1e-7, ...energy)
  for (let i = 0; i < size; i++) energy[i] = Math.max(0, 1 + Math.log10(energy[i] / ref + 1e-8) / 3)
  return { mel, energy }
}
