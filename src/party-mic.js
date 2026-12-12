// Recording uses each browser's native container. Exchange only mono PCM so
// Safari and Chromium can play one another's takes and score the same samples.
const rate = 16000
const maxSeconds = 22
const Offline = () => globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext

let output, stopCurrent

export async function unlockPlayback() {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!Context) throw new Error('이 브라우저에서는 녹음한 목소리를 재생할 수 없어요.')
  if (!output || output.state === 'closed') output = new Context()
  const context = output
  if (context.state !== 'running') {
    let timer
    try {
      // A background tab or a missing user gesture can leave resume() pending.
      await Promise.race([
        context.resume(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('화면을 눌러 소리 재생을 허용해 주세요.')), 3000)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
  return context
}

export function stopPlayback() {
  stopCurrent?.()
}

export async function releasePlayback() {
  stopPlayback()
  const context = output
  output = null
  if (context && context.state !== 'closed') await context.close()
}

export function playTake(blob) {
  stopPlayback()
  return new Promise((resolve, reject) => {
    let source, deadline
    const finish = (error) => {
      if (stopCurrent !== finish) return
      stopCurrent = null
      clearTimeout(deadline)
      if (source) {
        source.onended = null
        try {
          source.stop()
        } catch {
          // The device was interrupted before this source could start.
        }
        source.disconnect()
      }
      if (error) reject(error)
      else resolve()
    }
    stopCurrent = finish
    const failed = () => finish(new Error('녹음한 목소리를 재생할 수 없어요.'))
    deadline = setTimeout(failed, 6000)
    unlockPlayback()
      .then(async (context) => {
        if (stopCurrent !== finish) return
        const buffer = await context.decodeAudioData(await blob.arrayBuffer())
        if (stopCurrent !== finish) return
        source = context.createBufferSource()
        source.buffer = buffer
        source.connect(context.destination)
        source.onended = () => finish()
        source.start()
        clearTimeout(deadline)
        deadline = setTimeout(failed, buffer.duration * 1000 + 3000)
      })
      .catch(failed)
  })
}

async function toWave(chunks, seconds) {
  const Context = Offline()
  // decodeAudioData resamples to the destination rate, including 44.1 kHz inputs.
  const context = new Context(1, 1, rate)
  const decoded = await context.decodeAudioData(await new Blob(chunks).arrayBuffer())
  const frames = Math.min(decoded.length, Math.round(rate * seconds))
  if (!frames || decoded.sampleRate !== rate || !decoded.numberOfChannels) throw Error()
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i))
  const bytes = new ArrayBuffer(44 + frames * 2)
  const data = new DataView(bytes)
  const u16 = (offset, value) => data.setUint16(offset, value, true)
  const u32 = (offset, value) => data.setUint32(offset, value, true)
  const label = (offset, text) =>
    new Uint8Array(bytes, offset, text.length).set(new TextEncoder().encode(text))
  label(0, 'RIFF')
  u32(4, bytes.byteLength - 8)
  label(8, 'WAVEfmt ')
  u32(16, 16)
  u16(20, 1)
  u16(22, 1)
  u32(24, rate)
  u32(28, rate * 2)
  u16(32, 2)
  u16(34, 16)
  label(36, 'data')
  u32(40, frames * 2)
  let silent = true
  for (let i = 0; i < frames; i++) {
    let sample = 0
    for (const channel of channels) sample += channel[i]
    const pcm = Math.max(-32768, Math.min(32767, Math.round((sample * 32768) / channels.length)))
    if (pcm) silent = false
    data.setInt16(44 + i * 2, pcm, true)
  }
  return {
    blob: new Blob([bytes], { type: 'audio/wav' }),
    silent,
    score: silent ? 0 : null,
    seconds: frames / rate,
  }
}

function meter(stream, onLevel) {
  if (!output || !onLevel) return
  const node = output.createMediaStreamSource(stream)
  const analyser = output.createAnalyser()
  node.connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  // No connection to the speakers, even when several people play in one room.
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples)
    let energy = 0
    for (const x of samples) energy += x * x
    onLevel(Math.min(1, Math.sqrt(6 * Math.sqrt(energy / samples.length))))
  }, 40)
  return () => {
    clearInterval(timer)
    node.disconnect()
  }
}

export async function armMic() {
  if (!globalThis.navigator?.mediaDevices?.getUserMedia || !globalThis.MediaRecorder || !Offline()) {
    throw new Error('이 브라우저에서는 마이크를 쓸 수 없어요. HTTPS에서 최신 브라우저로 열어 주세요.')
  }
  let stream, recorder, track
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    track = stream.getAudioTracks()[0]
    if (!track || track.readyState === 'ended') throw Error()
    recorder = new MediaRecorder(stream)
  } catch (error) {
    stream?.getTracks().forEach((t) => t.stop())
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      throw new Error('브라우저에서 마이크 사용을 허용해 주세요.')
    }
    throw new Error('마이크를 시작할 수 없어요. 연결 상태나 다른 앱의 사용 여부를 확인해 주세요.')
  }

  const chunks = []
  let deadline, stopMeter, duration, onEnd
  let phase = 'armed'
  function release() {
    clearTimeout(deadline)
    if (!stream) return
    track.onended = null
    stopMeter?.()
    stream.getTracks().forEach((t) => t.stop())
    stream = null
  }
  function cancel() {
    if (phase === 'done') return
    phase = 'done'
    recorder.onstop = recorder.ondataavailable = recorder.onerror = null
    try {
      if (recorder.state !== 'inactive') recorder.stop()
    } catch {
      // Even a failed recorder must relinquish all device tracks.
    } finally {
      release()
      chunks.length = 0
    }
  }
  function finish(result) {
    if (phase === 'done') return
    cancel()
    onEnd(result)
  }
  const fail = () => finish({ error: '녹음을 저장하지 못했어요. 마이크를 확인하고 다시 시도해 주세요.' })
  function stop() {
    if (phase !== 'recording') return
    phase = 'stopping'
    try {
      recorder.stop()
    } catch {
      fail()
      return
    }
    release()
    // Bound both container finalization and decoding on interrupted devices.
    deadline = setTimeout(fail, 5000)
  }
  function start(options) {
    if (phase !== 'armed') return
    phase = 'recording'
    onEnd = options.onEnd
    duration = Math.min(maxSeconds, Number(options.seconds))
    if (!(duration > 0) || track.readyState === 'ended') {
      queueMicrotask(fail)
      return
    }
    track.onended = fail
    recorder.onerror = fail
    recorder.ondataavailable = ({ data }) => {
      if (data.size) chunks.push(data)
    }
    recorder.onstop = () => {
      if (phase !== 'stopping' || !chunks.length) return fail()
      toWave(chunks, duration).then(finish, fail)
    }
    try {
      recorder.start()
    } catch {
      queueMicrotask(fail)
      return
    }
    deadline = setTimeout(stop, duration * 1000)
    try {
      stopMeter = meter(stream, options.onLevel)
    } catch {
      // A missing level meter must not invalidate a working microphone.
    }
  }
  return { start, stop, cancel }
}
