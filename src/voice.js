const normalize = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '')

// NFD splits each Hangul syllable. Map initial and final consonants to the
// same letters so compatibility jamo and composed Hangul can compare equally.
const initial = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const final = 'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'
function jamo(text) {
  return Array.from(text.normalize('NFD'), (char) => {
    const code = char.charCodeAt(0)
    return initial[code - 0x1100] || final[code - 0x11a8] || char
  })
}

// One row of Levenshtein costs. Both omissions and extra words count.
function distance(a, b, prefix = false) {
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
  return prefix ? Math.min(...row) : row[b.length]
}

const similarity = (a, b) => 1 - distance(a, b) / Math.max(a.length, b.length)

function match(spoken, script) {
  if (!spoken || !script) return 0
  if (spoken === script) return 1
  const syllables = similarity(Array.from(spoken), Array.from(script))
  if (!/\p{Script=Hangul}/u.test(script)) return syllables
  const letters = similarity(jamo(spoken), jamo(script))
  return letters === 1 ? 1 : 0.4 * syllables + 0.6 * letters
}

export function scoreText(transcript, target, seconds, duration) {
  const textMatch = match(normalize(transcript), normalize(target))
  // Timing adjusts the text match, so unrelated speech cannot earn timing points.
  const timing =
    seconds > 0 && duration > 0 && Number.isFinite(seconds + duration)
      ? Math.min(seconds, duration) / Math.max(seconds, duration)
      : 1
  return Math.round(textMatch * (85 + 15 * timing))
}

// Each recognition segment has its own alternatives. Keep only the strongest
// prefixes before extending them, avoiding exponential work on long sessions.
function bestTranscript(segments, target) {
  const script = normalize(target)
  const letters = jamo(script)
  let phrases = ['']
  for (const [index, alternatives] of segments.entries()) {
    phrases = phrases.flatMap((prefix) => alternatives.map((part) => `${prefix} ${part}`.trim()))
    if (phrases.length > 8 && index < segments.length - 1) {
      phrases = phrases
        .map((text) => ({ text, cost: distance(jamo(normalize(text)), letters, true) }))
        .sort((a, b) => a.cost - b.cost)
        .slice(0, 8)
        .map(({ text }) => text)
    }
  }
  return phrases
    .map((text) => ({ text, score: match(normalize(text), script) }))
    .sort((a, b) => b.score - a.score)[0].text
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

const frameMs = 40
function speechSpan(frames) {
  if (frames.length < 3) return null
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
  return first === undefined ? 0 : (last - first + frameMs) / 1000
}

function meter(context, stream, onLevel) {
  const frames = []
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
        frames.push({ time: performance.now(), rms })
        onLevel(Math.min(1, Math.sqrt(6 * rms)))
      }, frameMs)
    } catch {
      // A suspended or unavailable meter is not evidence of silence.
    }
  }
  return () => {
    clearInterval(timer)
    context?.close().catch(() => {})
    return speechSpan(frames)
  }
}

// Recognition runs alongside MediaRecorder. It may be unsupported, offline, or
// denied separately from the mic. Keep the recording available for replay.
function listen(lang, target) {
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
  if (!Recognition) return null
  let recognizer
  let segments = []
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
    recognizer.maxAlternatives = 5
    recognizer.onresult = (event) => {
      // Results contain the full session, including revisions to interim text.
      segments = Array.from(event.results, (result) => {
        const choices = Array.from(result, (choice) => choice.transcript.trim()).filter(normalize)
        return [...new Set(choices)].slice(0, 5)
      }).filter((choices) => choices.length)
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
      return { transcript: bestTranscript(segments, target), noSpeech }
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
    const span = finishMeter()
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
    speech?.cancel()
    finish()
  }

  const started = performance.now()
  async function stop() {
    if (stopped) return
    const seconds = (performance.now() - started) / 1000
    const span = release()
    // Some mobile browsers never dispatch 'stop' after a hardware interruption.
    const timeout = setTimeout(finish, 3000)
    recorded.then(() => clearTimeout(timeout))
    const [, result] = await Promise.all([recorded, speech?.stop()])
    if (cancelled) return

    const silent = span === 0 || (span === null && !result?.transcript && !!result?.noSpeech)
    const speechSeconds = silent ? 0 : Math.min(span ?? seconds, seconds)
    const transcript = silent ? '' : result?.transcript || ''
    const blob = new Blob(chunks, { type: chunks[0]?.type || recorder.mimeType })
    const error = failed || !blob.size ? '녹음을 저장하지 못했어요. 다시 녹음해 주세요.' : null
    const score = transcript ? scoreText(transcript, target, speechSeconds, duration) : silent ? 0 : null
    onEnd({
      url: error ? '' : URL.createObjectURL(blob),
      blob,
      transcript,
      seconds,
      speechSeconds,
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
  speech = listen(lang, target)
  deadline = setTimeout(stop, Math.max(10, (Number(duration) || 0) + 6) * 1000)
  return { stop, cancel }
}
