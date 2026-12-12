import { trim } from './scoring/frontend.js'
import { features, acousticScore } from './scoring/acoustic.js'

async function decode(blob, range) {
  const Context = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext
  const ctx = new Context(1, 1, 16000)
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer())
  const samples = buffer.getChannelData(0)
  return trim(
    range ? samples.subarray(Math.round(range.start * 16000), Math.round(range.end * 16000)) : samples,
  )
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
    .then((reference) => {
      if (stage !== slot || !reference.length) return false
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
  const take = await decode(result.blob)
  if (!active()) return
  if (!take.length) {
    result.score = 0
    return
  }
  progress('이 기기에서 발음과 리듬을 비교하고 있어요…')
  const ready = await clip.ready
  if (!active() || clip !== stage) return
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
