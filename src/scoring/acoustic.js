// Compare spectral shape and rhythm, independent of microphone volume.
// 25 ms Hann frames, 20 ms hop, 24 perceptually spaced filters, 12 cepstral coefficients.
const windowSize = 400,
  bands = 24,
  coefficients = 12
const windowFn = Float32Array.from(
  { length: windowSize },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (windowSize - 1)),
)
const hz = Array.from({ length: bands + 2 }, (_, i) => 700 * (Math.pow(11, i / (bands + 1)) - 1) + 75)
const cosine = hz
  .slice(0, bands)
  .map((_, k) =>
    Float32Array.from({ length: coefficients }, (_, j) =>
      Math.cos((Math.PI * (j + 1) * (k + 0.5)) / bands),
    ),
  )
// A bank of Goertzel filters at three frequencies per band.
const filters = Array.from({ length: bands }, (_, i) =>
  [-0.45, 0, 0.45].map((o) => {
    const frequency = hz[i + 1] + Math.abs(o) * (hz[i + 1 + Math.sign(o)] - hz[i + 1])
    return 2 * Math.cos((2 * Math.PI * frequency) / 16000)
  }),
)

export function features(samples) {
  const frames = []
  const frame = new Float32Array(windowSize)
  let max = 0
  for (let t = 0; t + windowSize <= samples.length; t += 320) {
    let energy = 0
    for (let i = 0; i < frame.length; i++) {
      const sample = samples[t + i]
      energy += sample * sample
      frame[i] = (sample - 0.97 * (samples[t + i - 1] || 0)) * windowFn[i]
    }
    const vector = new Float32Array(coefficients)
    for (let k = 0; k < bands; k++) {
      let power = 0
      for (const f of filters[k]) {
        let a = 0,
          b = 0
        for (let j = 0; j < windowSize; j++) {
          const x = frame[j] + f * a - b
          b = a
          a = x
        }
        power += a * a + b * b - f * a * b
      }
      const v = Math.log(Math.max(1e-9, power))
      for (let j = 0; j < coefficients; j++) vector[j] += v * cosine[k][j]
    }
    frames.push({ vector, energy })
    max = Math.max(max, energy)
  }
  if (max < 0.001) return []
  const start = frames.findIndex((f) => f.energy > max * 0.003)
  let end = frames.length
  while (end > start && frames[end - 1].energy < max * 0.003) end--
  const active = frames.slice(start, end)
  const mean = new Float32Array(coefficients)
  for (const f of active) {
    f.energy = Math.max(0, 1 + Math.log10(f.energy / max + 1e-9) / 3)
    for (let j = 0; j < coefficients; j++) mean[j] += f.vector[j] / active.length
  }
  for (const { vector } of active) {
    for (let j = 0; j < coefficients; j++) vector[j] -= mean[j]
    const norm = Math.max(0.001, Math.hypot(...vector))
    for (let j = 0; j < coefficients; j++) vector[j] /= norm
  }
  return active
}

// Constrained dynamic time warping. Long skips and drastic changes in tempo cost points.
export function acousticScore(a, b) {
  if (a.length < 8 || b.length < 8) return 0
  const costs = new Float32Array(b.length + 1).fill(Infinity)
  costs[0] = 0
  for (let i = 1; i <= a.length; i++) {
    const x = a[i - 1]
    let diagonal = costs[0]
    costs[0] = Infinity
    for (let j = 1; j <= b.length; j++) {
      const up = costs[j],
        y = b[j - 1]
      if (Math.abs(i / a.length - j / b.length) > 0.22) costs[j] = Infinity
      else {
        let similarity = 0
        for (let k = 0; k < coefficients; k++) similarity += x.vector[k] * y.vector[k]
        const cost = 0.75 * (1 - similarity) + 0.5 * Math.abs(x.energy - y.energy)
        costs[j] = cost + Math.min(diagonal, Math.min(up, costs[j - 1]) + 0.12)
      }
      diagonal = up
    }
  }
  const error = costs[b.length] / Math.max(a.length, b.length)
  const pace = Math.min(a.length, b.length) / Math.max(a.length, b.length)
  return Math.round(100 * Math.min(1, Math.max(0, 1.15 - error * 1.65)) * Math.sqrt(pace))
}
