// The browser keeps each authorized source as a session-local Blob. Unlike the
// server's FFmpeg importer, this path must decode the whole MP4 before slicing.
const MiB = 1024 * 1024
const perFile = 16 * MiB
const batch = 128 * MiB
const rate = 16000

class SourceError extends Error {}

function check(ok, message) {
  if (!ok) throw new SourceError(message)
}

function directURL(value) {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return false
  let url
  try {
    url = new URL(value)
  } catch {
    return false
  }
  const host = url.hostname.replace(/\.$/, '')
  return (
    !url.username &&
    !url.password &&
    !url.hash &&
    host.includes('.') &&
    !/(^|\.)(localhost|local|internal|youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com)$/.test(
      host,
    ) &&
    !/^[\d.]+$/.test(host) &&
    !host.startsWith('[') &&
    !/^\/watch\/?$/i.test(url.pathname)
  )
}

async function manifest(file, knownIds) {
  check(file?.size > 0 && file.size <= MiB / 2, '512KB 이하의 JSON 목록을 선택해 주세요.')
  let rows
  try {
    rows = JSON.parse(await file.text())
  } catch {
    throw new SourceError('JSON 목록을 읽을 수 없어요.')
  }
  check(Array.isArray(rows) && rows.length && rows.length <= 90, '영상 목록에는 1~90개 항목이 필요해요.')
  const seen = new Set()
  for (const [index, row] of rows.entries()) {
    const { id, source, start, end, sha256 } = row ?? {}
    check(
      typeof id === 'string' && knownIds.has(id) && !seen.has(id),
      `${index + 1}번째 대사 ID가 없거나 중복됐어요.`,
    )
    seen.add(id)
    check(directURL(source), `${id} · MP4 파일의 직접 다운로드 HTTPS 주소를 확인해 주세요.`)
    const duration = Number.isFinite(start) && Number.isFinite(end) ? end - start : NaN
    check(
      Number.isFinite(duration) &&
        start >= 0 &&
        duration >= 0.2 - 1e-9 &&
        duration <= 10 + 1e-9 &&
        end <= 180,
      `${id} · 3분 이내 영상에서 0.2~10초 구간을 지정해 주세요.`,
    )
    check(
      sha256 === undefined || (typeof sha256 === 'string' && /^[0-9a-f]{64}$/i.test(sha256)),
      `${id} · SHA-256 값은 64자리여야 해요.`,
    )
  }
  return rows
}

async function download(row, remaining, signal) {
  const response = await fetch(row.source, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
    mode: 'cors',
    signal,
  })
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  check(
    response.status === 200 && response.body && ['video/mp4', 'application/octet-stream'].includes(type),
    'MP4 파일을 직접 제공하는 주소가 필요해요.',
  )
  const limit = Math.min(remaining, perFile)
  const tooBig = '파일당 16MB, 한 번에 128MB까지 받을 수 있어요.'
  check(Number(response.headers.get('content-length')) <= limit, tooBig)
  // Content-Length may be missing or describe compressed bytes. Bound the
  // stream itself before creating a Blob, including on chunked responses.
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    check(size <= limit, tooBig)
    chunks.push(value)
  }
  const blob = new Blob(chunks, { type: 'video/mp4' })
  check((await blob.slice(4, 8).text()) === 'ftyp', 'MP4 파일 형식을 확인해 주세요.')
  if (row.sha256) {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
    const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
    check(hex === row.sha256.toLowerCase(), '파일의 SHA-256 값이 목록과 달라요.')
  }
  return blob
}

async function verify(blob, clip, signal) {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  try {
    await new Promise((resolve, reject) => {
      video.onerror = () => reject(new SourceError('이 기기에서 재생할 수 없는 영상이에요.'))
      video.onloadedmetadata = () => {
        if (
          !video.videoWidth ||
          !video.videoHeight ||
          !Number.isFinite(video.duration) ||
          video.duration > 180 ||
          video.duration < clip.end - 0.01
        ) {
          reject(new SourceError('영상 길이와 지정한 구간을 확인해 주세요.'))
        } else if (clip.start) video.currentTime = clip.start
      }
      video.oncanplay = resolve
      signal.addEventListener('abort', reject, { once: true })
      video.src = clip.file
    })
  } finally {
    video.removeAttribute('src')
    video.load()
  }
  const context = new OfflineAudioContext(1, 1, rate)
  const audio = await context.decodeAudioData(await blob.arrayBuffer())
  const samples = audio.getChannelData(0)
  check(
    samples.length >= (clip.end - 0.05) * rate &&
      samples
        .subarray(Math.round(clip.start * rate), Math.round(clip.end * rate))
        .some((x) => Math.abs(x) > 0.001),
    '지정한 구간에 소리가 있는지 확인해 주세요.',
  )
}

/**
 * Import a selected JSON file of authorized MP4 links in list order.
 * Example row: { id: 'anime-01', source: 'https://media.example/scene.mp4', start: 1, end: 4 }
 * onProgress receives the 1-based item number and total before each download.
 * The caller must revoke successful URLs after use. A failed batch rolls back.
 * Never expose fetch error text, which might include a signed URL.
 */
export async function importSources(file, knownIds, onProgress, signal) {
  const rows = await manifest(file, knownIds)
  const clips = []
  let remaining = batch
  try {
    for (const row of rows) {
      const { id, start, end } = row
      const controller = new AbortController()
      const stop = () => controller.abort()
      const timer = setTimeout(stop, 45000)
      try {
        if (signal?.aborted) throw new Error()
        signal?.addEventListener('abort', stop, { once: true })
        onProgress?.(clips.length + 1, rows.length)
        const blob = await download(row, remaining, controller.signal)
        if (controller.signal.aborted) throw new Error()
        remaining -= blob.size
        const clip = { id, file: URL.createObjectURL(blob), start, end, duration: end - start }
        clips.push(clip)
        // Native audio decoding cannot itself be aborted. Release the UI
        // and the Blob URL promptly even if the decoder stalls.
        await Promise.race([
          verify(blob, clip, controller.signal),
          new Promise((_, reject) => controller.signal.addEventListener('abort', reject, { once: true })),
        ])
      } catch (error) {
        if (signal?.aborted) throw new DOMException('영상 가져오기를 취소했어요.', 'AbortError')
        if (controller.signal.aborted) throw new SourceError(`${id} · 영상 확인 시간이 초과됐어요.`)
        const reason =
          error instanceof SourceError
            ? error.message
            : '영상 주소, 교차 출처 공개 설정(CORS), 음성을 확인해 주세요.'
        throw new SourceError(`${id} · ${reason}`)
      } finally {
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
        stop()
      }
    }
    return clips
  } catch (error) {
    for (const clip of clips) URL.revokeObjectURL(clip.file)
    throw error
  }
}
