import assert from 'node:assert/strict'
import { test } from 'node:test'
import { armMic, playTake, stopPlayback, unlockPlayback, releasePlayback } from '../src/party-mic.js'

function mock(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { value, configurable: true })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original)
    else delete globalThis[key]
  })
}

async function setup(t, { fault, channels = [[1, 0.5, 0, -1]] } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const track = {
    readyState: 'live',
    stop: t.mock.fn(() => {
      track.readyState = 'ended'
    }),
  }
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] }
  const getUserMedia = t.mock.fn(async () => {
    if (fault === 'denied') throw new DOMException('denied', 'NotAllowedError')
    return stream
  })
  mock(t, 'navigator', { mediaDevices: { getUserMedia } })
  const recorder = {
    state: 'inactive',
    start: t.mock.fn(() => {
      if (fault === 'start') throw Error()
      recorder.state = 'recording'
    }),
    stop: t.mock.fn(() => {
      if (fault === 'stop') throw Error()
      recorder.state = 'inactive'
      if (fault !== 'timeout')
        queueMicrotask(() => {
          recorder.ondataavailable?.({ data: new Blob(['packet']) })
          recorder.onstop?.()
        })
    }),
  }
  mock(
    t,
    'MediaRecorder',
    class {
      constructor(s) {
        assert.equal(s, stream)
        if (fault === 'open') throw Error()
        return recorder
      }
    },
  )
  mock(
    t,
    'OfflineAudioContext',
    class {
      constructor(n, len, sampleRate) {
        assert.equal(sampleRate, 16000)
      }
      async decodeAudioData(bytes) {
        assert.equal(new TextDecoder().decode(bytes), 'packet')
        if (fault === 'decode') throw Error()
        return {
          numberOfChannels: channels.length,
          length: channels[0].length,
          sampleRate: 16000,
          getChannelData: (i) => channels[i],
        }
      }
    },
  )
  const result = Promise.withResolvers()
  const onEnd = t.mock.fn(result.resolve)
  const arm = async () => armMic()
  return { recorder, track, getUserMedia, arm, onEnd, result: result.promise }
}

test('arming acquires permission without capturing; start is synchronous, stop is final', async (t) => {
  const { arm, recorder, track, getUserMedia, onEnd, result } = await setup(t, {
    channels: [
      [1, 1, -1, -1],
      [1, 0, 1, -1],
    ],
  })
  const mic = await arm()
  t.mock.timers.tick(10000)
  assert.equal(getUserMedia.mock.callCount(), 1)
  assert.equal(recorder.start.mock.callCount(), 0)
  mic.start({ seconds: 3, onEnd })
  mic.start({ seconds: 3, onEnd })
  assert.equal(recorder.start.mock.callCount(), 1)
  mic.stop()
  mic.stop()
  assert.equal(track.stop.mock.callCount(), 1)
  const { blob, seconds, silent, score } = await result
  assert.equal(blob.type, 'audio/wav')
  assert.equal(blob.size, 44 + 2 * 4)
  assert.equal(seconds, 4 / 16000)
  assert.equal(silent, false)
  assert.equal(score, null)
  const bytes = await blob.arrayBuffer()
  const view = new DataView(bytes)
  const text = (offset, len) => new TextDecoder().decode(bytes.slice(offset, offset + len))
  assert.equal(text(0, 4), 'RIFF')
  assert.equal(text(8, 8), 'WAVEfmt ')
  assert.equal(text(36, 4), 'data')
  assert.deepEqual(
    [4, 16, 24, 28, 40].map((pos) => view.getUint32(pos, true)),
    [44, 16, 16000, 32000, 8],
  )
  assert.deepEqual(
    [20, 22, 32, 34].map((pos) => view.getUint16(pos, true)),
    [1, 1, 2, 16],
  )
  assert.deepEqual(
    [44, 46, 48, 50].map((pos) => view.getInt16(pos, true)),
    [32767, 16384, 0, -32768],
  )
  t.mock.timers.tick(30000)
  assert.equal(onEnd.mock.callCount(), 1)
  assert.equal(recorder.stop.mock.callCount(), 1)
})

test('automatic deadline truncates codec padding and handles digital silence', async (t) => {
  const { arm, track, onEnd, result } = await setup(t, { channels: [new Float32Array(360000)] })
  const mic = await arm()
  mic.start({ seconds: 45, onEnd })
  t.mock.timers.tick(21999)
  assert.equal(track.readyState, 'live')
  t.mock.timers.tick(1)
  const { blob, seconds, silent, score } = await result
  assert.equal(seconds, 22)
  assert.equal(blob.size, 44 + 22 * 32000)
  assert.equal(track.readyState, 'ended')
  assert.equal(silent, true)
  assert.equal(score, 0)
})

for (const stage of ['armed', 'recording', 'stopping']) {
  test('cancel while ' + stage + ' suppresses submission and releases microphone', async (t) => {
    const { arm, track, onEnd } = await setup(t)
    const mic = await arm()
    if (stage !== 'armed') mic.start({ seconds: 2, onEnd })
    if (stage === 'stopping') mic.stop()
    mic.cancel()
    mic.cancel()
    await Promise.resolve()
    t.mock.timers.tick(30000)
    assert.equal(track.stop.mock.callCount(), 1)
    assert.equal(onEnd.mock.callCount(), 0)
  })
}
for (const fault of ['open', 'denied']) {
  test('arm failure ' + fault + ' returns a device message', async (t) => {
    const { arm, track } = await setup(t, { fault })
    await assert.rejects(arm(), /마이크/)
    if (fault === 'open') assert.equal(track.readyState, 'ended')
  })
}

for (const fault of ['start', 'stop', 'timeout', 'decode', 'interrupt']) {
  test('capture failure ' + fault + ' cannot produce a score or leak a mic', async (t) => {
    const { arm, track, onEnd, result } = await setup(t, { fault })
    const mic = await arm()
    mic.start({ seconds: 2, onEnd })
    if (fault === 'interrupt') track.onended()
    else if (fault !== 'start') mic.stop()
    if (fault === 'timeout') t.mock.timers.tick(5000)
    const item = await result
    assert.match(item.error, /녹음/)
    assert.equal(item.blob, undefined)
    t.mock.timers.tick(30000)
    assert.equal(onEnd.mock.callCount(), 1)
    assert.equal(track.stop.mock.callCount(), 1)
  })
}

test('unlock, natural playback, replacement and cancellation share one context', async (t) => {
  const sources = []
  const close = t.mock.fn(async () => {})
  mock(
    t,
    'AudioContext',
    class {
      state = 'suspended'
      close = close
      async resume() {
        this.state = 'running'
      }
      async decodeAudioData() {
        return { duration: 1 }
      }
      createBufferSource() {
        const source = { connect() {}, disconnect() {}, start: t.mock.fn(), stop: t.mock.fn() }
        sources.push(source)
        return source
      }
    },
  )
  t.after(releasePlayback)
  const context = await unlockPlayback()
  assert.equal(context, await unlockPlayback())
  const blob = new Blob(['voice'])
  const first = playTake(blob)
  const second = playTake(blob)
  await first
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(sources.length, 1)
  assert.equal(sources[0].start.mock.callCount(), 1)
  sources[0].onended()
  await second
  const third = playTake(blob)
  await new Promise((resolve) => setImmediate(resolve))
  stopPlayback()
  await third
  assert.equal(sources[1].stop.mock.callCount(), 1)
  await releasePlayback()
  assert.equal(close.mock.callCount(), 1)
})
