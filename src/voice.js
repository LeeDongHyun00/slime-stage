function openMeter() {
  // Request playback privileges during the tap, before the mic permission prompt.
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!Context) return null
  try {
    const context = new Context()
    if (context.state === 'suspended') context.resume().catch(() => {})
    return context
  } catch {
    return null
  }
}

const frameMs = 40
function speechSpan(frames, seconds) {
  const coverage = (frames.length * frameMs) / (seconds * 1000)
  if (frames.length < 3 || coverage < 0.75) return null
  // Only sustained digital silence is conclusive. Any signal, including a
  // whisper below the display threshold, goes to the local waveform model.
  if (frames.every(({ rms }) => rms === 0)) return 0
  // Adapt to background noise, capping the threshold so a continuous voice
  // isn't mistaken for noise. A single impulse doesn't establish speech.
  const levels = frames.map(({ rms }) => rms).sort((a, b) => a - b)
  const floor = levels[Math.floor(levels.length * 0.15)]
  const loud = levels[Math.floor(levels.length * 0.95)]
  const threshold = Math.max(0.005, Math.min(floor * 2.5, loud * 0.3))
  let previous = -Infinity
  let first
  let last
  for (const { rms, time } of frames) {
    if (rms < threshold) continue
    if (time - previous <= frameMs * 2.5) {
      first ??= previous
      last = time
    }
    previous = time
  }
  // Include natural pauses between words, excluding the quiet ends only.
  return first === undefined ? null : (last - first + frameMs) / 1000
}

function meter(context, stream, onLevel) {
  const frames = []
  let interrupted = false
  let timer
  if (context) {
    try {
      const analyser = context.createAnalyser()
      analyser.fftSize = 2048
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      timer = setInterval(() => {
        if (context.state !== 'running') {
          interrupted = true
          return
        }
        try {
          analyser.getFloatTimeDomainData(samples)
        } catch {
          interrupted = true
          clearInterval(timer)
          return
        }
        let energy = 0
        for (const sample of samples) energy += sample * sample
        const rms = Math.sqrt(energy / samples.length)
        frames.push({ time: performance.now(), rms })
        onLevel(Math.min(1, Math.sqrt(6 * rms)))
      }, frameMs)
    } catch {
      // A suspended or unavailable meter is not evidence of silence.
    }
  }
  return (seconds) => {
    clearInterval(timer)
    context?.close().catch(() => {})
    return interrupted || !seconds ? null : speechSpan(frames, seconds)
  }
}

export async function startTake({ duration, onLevel = () => {}, onEnd }) {
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
    throw new Error('마이크 녹음이 지원되지 않아요. HTTPS로 접속하거나 최신 브라우저를 이용해 주세요.')
  }
  const context = openMeter()
  let stream
  let recorder
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    // Let each browser choose its native playback format (e.g. Safari MP4).
    recorder = new MediaRecorder(stream)
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop())
    context?.close().catch(() => {})
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      throw new Error('브라우저에서 마이크 사용을 허용해 주세요.')
    }
    throw new Error('마이크를 시작할 수 없어요. 연결 상태와 다른 앱의 마이크 사용 여부를 확인해 주세요.')
  }

  const finishMeter = meter(context, stream, onLevel)
  const chunks = []
  let failed = false
  let stopped = false
  let cancelled = false
  let deadline
  let finish
  const recorded = new Promise((resolve) => {
    finish = resolve
  })

  function release(seconds) {
    stopped = true
    clearTimeout(deadline)
    const span = finishMeter(seconds)
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop()
      } catch {
        failed = true
        finish()
      }
    }
    stream.getTracks().forEach((track) => track.stop())
    return span
  }

  function cancel() {
    cancelled = true
    if (!stopped) release()
    finish()
  }

  const started = performance.now()
  async function stop() {
    if (stopped) return
    const seconds = (performance.now() - started) / 1000
    const span = release(seconds)
    // Some mobile browsers never dispatch 'stop' after a hardware interruption.
    const timeout = setTimeout(finish, 3000)
    await recorded
    clearTimeout(timeout)
    if (cancelled) return

    const silent = span === 0
    const speechSeconds = silent ? 0 : Math.min(span ?? seconds, seconds)
    const blob = new Blob(chunks, { type: chunks[0]?.type || recorder.mimeType })
    const error = failed || !blob.size ? '녹음을 저장하지 못했어요. 다시 녹음해 주세요.' : null
    onEnd({
      url: error ? '' : URL.createObjectURL(blob),
      blob,
      seconds,
      speechSeconds,
      silent,
      error,
      score: !error && silent ? 0 : null,
    })
  }

  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data)
  }
  recorder.onstop = () => {
    finish()
    stop()
  }
  recorder.onerror = () => {
    failed = true
    finish()
    stop()
  }

  try {
    recorder.start()
  } catch {
    cancel()
    throw new Error('녹음을 시작할 수 없어요. 브라우저의 녹음 설정을 확인해 주세요.')
  }
  deadline = setTimeout(stop, Math.max(10, (Number(duration) || 0) + 6) * 1000)
  return { stop, cancel, started }
}
