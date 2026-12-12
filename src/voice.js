const normalize = (text) =>
  Array.from(
    String(text ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]/gu, ''),
  )

// One row of Levenshtein costs. Both omissions and extra words count.
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = Math.min(above + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return row[b.length]
}

export function scoreText(transcript, target, seconds, duration) {
  const spoken = normalize(transcript)
  const script = normalize(target)
  if (!spoken.length || !script.length) return 0
  const similarity = 1 - distance(spoken, script) / Math.max(spoken.length, script.length)
  // Timing adjusts the text match, so unrelated speech cannot earn timing points.
  const timing =
    seconds > 0 && duration > 0 && Number.isFinite(seconds + duration)
      ? Math.min(seconds, duration) / Math.max(seconds, duration)
      : 1
  return Math.round(similarity * (85 + 15 * timing))
}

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

function meter(context, stream, onLevel) {
  let frames = 0
  let audible = 0
  let timer
  if (context) {
    try {
      const analyser = context.createAnalyser()
      analyser.fftSize = 2048
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      timer = setInterval(() => {
        if (context.state !== 'running') return
        analyser.getFloatTimeDomainData(samples)
        let energy = 0
        for (const sample of samples) energy += sample * sample
        const rms = Math.sqrt(energy / samples.length)
        frames++
        if (rms >= 0.005) audible++
        onLevel(Math.min(1, Math.sqrt(6 * rms)))
      }, 40)
    } catch {
      // A suspended or unavailable meter is not evidence of silence.
    }
  }
  return () => {
    clearInterval(timer)
    context?.close().catch(() => {})
    return frames >= 3 ? audible < 2 : null
  }
}

// Recognition runs alongside MediaRecorder. It may be unsupported, offline, or
// denied separately from the mic. Keep the recording available for replay.
function listen(lang) {
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
  if (!Recognition) return null
  let recognizer
  let transcript = ''
  let noSpeech = false
  let finish
  const ended = new Promise((resolve) => {
    finish = resolve
  })
  try {
    recognizer = new Recognition()
    recognizer.lang = lang
    recognizer.continuous = true
    recognizer.interimResults = true
    recognizer.onresult = (event) => {
      // Results contain the full session, including revisions to interim text.
      transcript = Array.from(event.results, (result) => result[0].transcript.trim())
        .join(' ')
        .trim()
    }
    recognizer.onerror = (event) => {
      noSpeech = event.error === 'no-speech'
      finish()
    }
    recognizer.onend = finish
    recognizer.start()
  } catch {
    return null
  }

  function cancel() {
    try {
      recognizer.abort()
    } catch {
      /* Already inactive. */
    }
    finish()
  }
  return {
    cancel,
    async stop() {
      try {
        recognizer.stop()
      } catch {
        finish()
      }
      // Allow the final transcript to arrive, even after the recorder stops.
      const timeout = setTimeout(cancel, 2000)
      await ended
      clearTimeout(timeout)
      return { transcript, noSpeech }
    },
  }
}

export async function startTake({ lang = 'ko-KR', target, duration, onLevel = () => {}, onEnd }) {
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
  let speech
  let deadline
  let finish
  const recorded = new Promise((resolve) => {
    finish = resolve
  })

  function release() {
    stopped = true
    clearTimeout(deadline)
    const silent = finishMeter()
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop()
      } catch {
        failed = true
        finish()
      }
    }
    stream.getTracks().forEach((track) => track.stop())
    return silent
  }

  function cancel() {
    cancelled = true
    if (!stopped) release()
    speech?.cancel()
    finish()
  }

  const started = performance.now()
  async function stop() {
    if (stopped) return
    const seconds = (performance.now() - started) / 1000
    const quiet = release()
    // Some mobile browsers never dispatch 'stop' after a hardware interruption.
    const timeout = setTimeout(finish, 3000)
    recorded.then(() => clearTimeout(timeout))
    const [, result] = await Promise.all([recorded, speech?.stop()])
    if (cancelled) return

    const transcript = result?.transcript || ''
    const silent = !transcript && (quiet ?? result?.noSpeech ?? false)
    const blob = new Blob(chunks, { type: chunks[0]?.type || recorder.mimeType })
    const error = failed || !blob.size ? '녹음을 저장하지 못했어요. 다시 녹음해 주세요.' : null
    const score = transcript ? scoreText(transcript, target, seconds, duration) : silent ? 0 : null
    onEnd({
      url: error ? '' : URL.createObjectURL(blob),
      transcript,
      seconds,
      silent,
      error,
      score: error ? null : score,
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
  speech = listen(lang)
  deadline = setTimeout(stop, Math.max(10, (Number(duration) || 0) + 6) * 1000)
  return { stop, cancel }
}
