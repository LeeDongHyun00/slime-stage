import { trim } from './scoring/frontend.js'
import { features, acousticScore } from './scoring/acoustic.js'
import { speechWindow } from './dub-timing.js'
import { encodeWave } from './wave.js'

async function decode(blob, range) {
  const Context = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext
  const ctx = new Context(1, 1, 16000)
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer())
  const samples = buffer.getChannelData(0)
  return range ? samples.subarray(Math.round(range.start * 16000), Math.round(range.end * 16000)) : samples
}

let worker, request, stage
function terminate() {
  worker?.terminate()
  worker = null
  request?.(null)
}

export function cancelComparison() {
  if (request?.take) {
    terminate()
    stage = null
  }
}

export function releaseModel() {
  stage = null
  terminate()
}

function run(message) {
  return new Promise((resolve) => {
    const finish = (data) => {
      if (request !== finish) return
      clearTimeout(timer)
      request = null
      if (!data || data.error) {
        terminate()
        resolve(null)
      } else resolve(data)
    }
    const timer = setTimeout(() => finish(null), message.take ? 12000 : 20000)
    request = finish
    request.take = !!message.take
    try {
      worker ??= new Worker(new URL('./recognition.worker.js', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => finish(data)
      worker.onerror = () => finish(null)
      worker.postMessage(message)
    } catch {
      finish(null)
    }
  })
}

export function prepareComparison(c) {
  if (stage?.clip === c) return stage
  if (request) terminate()
  const slot = (stage = { clip: c })
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 12000)
  slot.ready = fetch(c.reference || c.file, { signal: controller.signal })
    .then((r) => {
      if (!r.ok) throw Error('Reference unavailable')
      return r.blob()
    })
    .then((blob) => decode(blob, c.range))
    .then((samples) => {
      if (stage !== slot) return false
      // Synthetic pronunciation guides have no timing relationship to a movie.
      if (c.original && !c.reference) slot.speech = speechWindow(samples)
      const reference = trim(samples)
      if (!reference.length) return false
      slot.reference = reference
      const url = new URL('./models/encoder.onnx', document.baseURI).href
      return run({ url, reference })
    })
    .catch(() => false)
    .finally(() => clearTimeout(timeout))
  return slot
}

export async function compareTake(result, c, active, progress) {
  if (result.silent) return
  const clip = prepareComparison(c)
  const samples = await decode(result.blob)
  if (!active()) return
  const take = trim(samples)
  if (result.dub) {
    // MediaRecorder WebM streams may lack a seek table. Use the already
    // decoded microphone waveform so a seek never returns to the first word.
    const wave = encodeWave([samples], samples.length, 16000)
    const url = URL.createObjectURL(wave.blob)
    URL.revokeObjectURL(result.url)
    result.url = url
    result.dub.voice = speechWindow(samples)
    result.dub.duration = wave.seconds
  }
  if (!take.length) {
    result.score = 0
    return
  }
  progress('이 기기에서 발음과 리듬을 비교하고 있어요…')
  const ready = await clip.ready
  if (!active() || clip !== stage) return
  if (result.dub) result.dub.reference = clip.speech
  if (!clip.reference) {
    stage = null
    throw Error('Reference unavailable')
  }
  const verdict = ready && worker && (await run({ take }))
  if (!active()) return
  if (verdict) Object.assign(result, verdict)
  else {
    result.score = acousticScore(features(clip.reference), features(take))
    result.mode = 'basic'
  }
}
