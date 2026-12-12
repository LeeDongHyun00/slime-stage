// Locate the first and last sustained sounds before the scoring model trims
// the waveform. Keep pauses inside a line, including a pause between speakers.
export function speechWindow(samples, sampleRate = 16000) {
  if (!samples?.length || !Number.isFinite(sampleRate) || sampleRate <= 0) return null
  const width = Math.max(1, Math.round(sampleRate * 0.02))
  const levels = []
  // Suppress low frequencies from handling the mic or a film's soundtrack.
  const coefficient = 1 - Math.exp((-2 * Math.PI * 260) / sampleRate)
  let low = 0
  for (let i = 0; i + width <= samples.length; i += width) {
    let power = 0
    for (let j = i; j < i + width; j++) {
      low += coefficient * (samples[j] - low)
      power += (samples[j] - low) ** 2
    }
    levels.push(Math.sqrt(power / width))
  }
  if (levels.length < 6) return null
  // Ignore the silent padding before the scene loads and after the actor
  // finishes. It must not lower the threshold for the same recorded line.
  const sorted = levels.filter((x) => x >= 0.001).sort((a, b) => a - b)
  if (sorted.length < 6) return null
  const floor = sorted[Math.floor(sorted.length * 0.1)]
  const loud = sorted[Math.max(Math.floor(sorted.length * 0.95), sorted.length - 12)]
  if (loud < 0.0015 || (sorted.length === levels.length && floor > loud * 0.82)) return null
  const threshold = Math.max(0.001, loud * 0.14, Math.min(floor * 2, loud * 0.35))

  // A tap on the record or stop button must not set the spoken boundaries.
  function sustained(i, step) {
    if (levels[i] < threshold) return false
    let count = 0
    for (let j = 0; j < 6; j++) if (levels[i + j * step] >= threshold) count++
    return count >= 4
  }
  const first = levels.findIndex((_, i) => sustained(i, 1))
  let last = levels.length - 1
  while (last > first && !sustained(last, -1)) last--
  if (first < 0 || last - first < 5) return null
  return { start: (first * width) / sampleRate, end: ((last + 1) * width) / sampleRate }
}

const positive = (n) => (Number.isFinite(n) && n > 0 ? n : 0)
function bounded(window, length) {
  const start = positive(window?.start)
  const end = Math.min(positive(window?.end), length)
  return end > start ? { start, end } : null
}

// All times are in seconds. At scene time 'at', play the recording from
// 'from' to 'to' at the given pitch-preserving playback rate.
export function planDub({ duration, voice, reference, clipLength, captureOffset }) {
  const length = positive(duration)
  const scene = positive(clipLength) || length
  const delay = positive(captureOffset)
  const spoken = bounded(voice, length)
  // Some official captions identify just one edge of a phrase. An unknown
  // first word is not evidence that the actor speaks at the first frame.
  const start =
    Number.isFinite(reference?.start) && reference.start >= 0 && reference.start < scene
      ? reference.start
      : null
  const end =
    Number.isFinite(reference?.end) && reference.end > (start ?? 0) && reference.end <= scene
      ? reference.end
      : null
  if (!spoken) {
    // A steady signal may include speech from before the first frame.
    // A loading delay alone is never a reason to cut the recording.
    const at = Math.min(start ?? 0, Math.max(0, scene - length))
    return { from: 0, to: length, at, rate: 1 }
  }

  const span = spoken.end - spoken.start
  // Only a complete cue supplies a target duration. Otherwise keep the
  // player's timing relative to the first playing frame, not the tap.
  const ideal = start !== null && end !== null ? span / (end - start) : 1
  const desired = Math.abs(ideal - 1) < 0.02 ? 1 : Math.min(1.14, Math.max(0.9, ideal))
  const limit = end ?? scene
  const rate = Math.min(1.2, Math.max(desired, span / scene))
  const recorded = Math.max(0, spoken.start - delay)
  const onset = start ?? (recorded < scene ? recorded : 0)
  const aligned = Math.min(onset, Math.max(0, limit - span / rate))

  // Preserve quiet consonants when seeking. If a long line still runs past
  // the last frame at 1.2x, let it finish instead of dropping the last word.
  const lead = Math.min(0.1, spoken.start, aligned * rate)
  const tail = Math.min(0.16, Math.max(0, (scene - aligned) * rate - span))
  return {
    from: spoken.start - lead,
    to: Math.min(length, spoken.end + tail),
    at: Math.max(0, aligned - lead / rate),
    rate,
  }
}
