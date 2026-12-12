// The browser and the training scripts share this exact feature extractor.
const width = 384

function normalize(layer, frames) {
  const n = Math.ceil(frames / 2)
  const out = new Float32Array(n * width)
  const means = new Float64Array(width),
    variance = new Float64Array(width)
  // Average adjacent encoder steps (40 ms), then remove stationary components
  // such as microphone response. Limit the influence of high-variance channels.
  for (let i = 0; i < n; i++) {
    const next = Math.min(frames - 1, i * 2 + 1)
    for (let k = 0; k < width; k++) {
      const x = (layer[2 * i * width + k] + layer[next * width + k]) / 2
      out[i * width + k] = x
      means[k] += x / n
      variance[k] += (x * x) / n
    }
  }
  for (let k = 0; k < width; k++) variance[k] = Math.max(0, variance[k] - means[k] ** 2)
  const floor = variance.slice().sort()[width / 2] + 1e-7
  for (let i = 0; i < n; i++) {
    let norm = 1e-9
    for (let k = 0; k < width; k++) {
      const x = (out[i * width + k] - means[k]) / Math.sqrt(floor + variance[k])
      out[i * width + k] = x
      norm += x * x
    }
    norm = Math.sqrt(norm)
    for (let k = 0; k < width; k++) out[i * width + k] /= norm
  }
  return out
}

export function representation(energy, early, late) {
  const n = energy.length
  if (n < 8 || early.length < n * width || late.length < n * width) throw Error('Incomplete encoder output')
  return {
    frames: n,
    energy: Float32Array.from(
      { length: Math.ceil(n / 2) },
      (_, i) => (energy[i * 2] + (energy[i * 2 + 1] ?? energy[i * 2])) / 2,
    ),
    early: normalize(early, n),
    late: normalize(late, n),
  }
}

function similarity(a, b, i, j) {
  let dot = 0
  const x = i * width,
    y = j * width
  for (let k = 0; k < width; k++) dot += a[x + k] * b[y + k]
  return dot
}

export function align(a, b) {
  const n = a.energy.length,
    m = b.energy.length
  const pace = Math.min(a.frames, b.frames) / Math.max(a.frames, b.frames)
  const size = n * m
  const early = new Float32Array(size),
    late = new Float32Array(size)
  const direction = new Uint8Array(size)
  const cost = new Float64Array(m + 1).fill(Infinity)
  cost[0] = 0
  // Time warping restricted to a band in normalized time. Charge a penalty
  // on repeated steps to avoid matching a single sound to an entire word.
  for (let i = 0; i < n; i++) {
    let diag = cost[0]
    cost[0] = Infinity
    for (let j = 0; j < m; j++) {
      const k = i * m + j
      const up = cost[j + 1],
        left = cost[j]
      if (Math.abs((i + 0.5) / n - (j + 0.5) / m) > 0.26) cost[j + 1] = Infinity
      else {
        early[k] = similarity(a.early, b.early, i, j)
        late[k] = similarity(a.late, b.late, i, j)
        const skip = Math.min(up, left) + 0.12
        direction[k] = diag <= skip ? 0 : up < left ? 1 : 2
        cost[j + 1] = Math.min(diag, skip) + Math.max(0, 0.55 - 0.4 * early[k] - 0.6 * late[k])
      }
      diag = up
    }
  }
  const first = [],
    last = []
  let energyError = 0,
    drift = 0
  let i = n - 1,
    j = m - 1
  while (i >= 0 && j >= 0) {
    const k = i * m + j
    first.push(early[k])
    last.push(late[k])
    energyError += Math.abs(a.energy[i] - b.energy[j])
    drift += Math.abs((i + 0.5) / n - (j + 0.5) / m)
    if (direction[k] !== 2) i--
    if (direction[k] !== 1) j--
  }
  const count = first.length
  const mean = (x) => x.reduce((s, v) => s + v, 0) / count
  function stats(x) {
    x.sort((a, b) => a - b)
    return [mean(x), x[Math.floor(count * 0.2)], x[Math.floor(count * 0.8)]]
  }
  return {
    x: [...stats(first), ...stats(last)],
    pace,
    rhythm: Math.max(0, 1 - (1.55 * energyError + 1.4 * drift) / count),
  }
}
