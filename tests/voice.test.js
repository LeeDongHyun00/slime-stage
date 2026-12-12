import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scoreText, startTake } from '../src/voice.js'

test('matching ignores punctuation, compatibility glyphs, spacing and letter case', () => {
  assert.equal(scoreText('HeLLo, WORLD!', 'Ｈello world', 2, 2), 100)
  assert.equal(scoreText('안녕친구'.normalize('NFD'), '안녕, 친구!', 1, 1), 100)
  assert.equal(scoreText('こんにちは！', 'こんにちは', 2, 2), 100)
})

test('edits reduce the score, and timing alone never earns points', () => {
  assert.equal(scoreText('! ', 'hello', 1, 1), 0)
  assert.equal(scoreText('xyz', 'hello', 1, 1), 0)
  assert.equal(scoreText('helo', 'hello', 1, 1), 80)
  assert.equal(scoreText('hello hello', 'hello', 2, 2), 50)
  assert.equal(scoreText('hello', 'hello', 2, 1), 93)
  assert.equal(scoreText('hello', 'hello', 1, 2), 93)
})

function setup(t, { amplitude = 0.4, recognize = false, denied = false } = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const track = { stop: t.mock.fn() }
  const onEnd = t.mock.fn()
  const onLevel = t.mock.fn()
  const options = { target: 'good morning', lang: 'en-US', duration: 2, onEnd, onLevel }
  const mockGlobal = (name, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else delete globalThis[name]
    })
  }
  mockGlobal('navigator', {
    mediaDevices: {
      async getUserMedia() {
        if (denied) throw new DOMException('denied', 'NotAllowedError')
        return { getTracks: () => [track] }
      },
    },
  })
  mockGlobal(
    'MediaRecorder',
    class {
      start() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
        queueMicrotask(() => {
          this.ondataavailable({ data: new Blob(['audio'], { type: 'audio/webm' }) })
          this.onstop()
        })
      }
    },
  )
  mockGlobal(
    'AudioContext',
    class {
      state = 'running'
      createAnalyser() {
        return { getFloatTimeDomainData: (samples) => samples.fill(amplitude) }
      }
      createMediaStreamSource() {
        return { connect() {} }
      }
      async close() {
        this.state = 'closed'
      }
    },
  )
  if (recognize)
    mockGlobal(
      'webkitSpeechRecognition',
      class {
        start() {
          this.onresult({ results: [[{ transcript: 'bad' }]] })
        }
        stop() {
          queueMicrotask(() => {
            this.onresult({ results: [[{ transcript: 'Good' }], [{ transcript: 'morning!' }]] })
            this.onend()
          })
        }
      },
    )
  t.after(() => {
    for (const call of onEnd.mock.calls) URL.revokeObjectURL(call.arguments[0].url)
  })
  return { track, options }
}

test('a late transcript replaces interim text, double stop finishes once', async (t) => {
  const { track, options } = setup(t, { recognize: true })
  const take = await startTake(options)
  await Promise.all([take.stop(), take.stop()])
  assert.equal(track.stop.mock.callCount(), 1)
  assert.equal(options.onEnd.mock.callCount(), 1)
  const [{ transcript, score, seconds, url }] = options.onEnd.mock.calls[0].arguments
  assert.equal(transcript, 'Good morning!')
  assert.equal(score, scoreText(transcript, options.target, seconds, options.duration))
  assert.equal(await (await fetch(url)).text(), 'audio')
})

test('unavailable recognition still returns audio for manual scoring', async (t) => {
  const { options } = setup(t)
  const take = await startTake(options)
  t.mock.timers.tick(400)
  await take.stop()
  assert.ok(options.onLevel.mock.calls.some((call) => call.arguments[0] > 0))
  const [{ score, silent, url }] = options.onEnd.mock.calls[0].arguments
  assert.ok(url)
  assert.equal(score, null)
  assert.equal(silent, false)
})

test('auto-stop at ten seconds releases the mic and scores silence as zero', async (t) => {
  const { options, track } = setup(t, { amplitude: 0 })
  const done = new Promise((resolve) => {
    options.onEnd = resolve
  })
  await startTake(options)
  t.mock.timers.tick(9999)
  assert.equal(track.stop.mock.callCount(), 0)
  t.mock.timers.tick(1)
  assert.equal(track.stop.mock.callCount(), 1)
  const { silent, score, url } = await done
  URL.revokeObjectURL(url)
  assert.equal(silent, true)
  assert.equal(score, 0)
})

test('cancelling during finalization suppresses the pending result', async (t) => {
  const { options, track } = setup(t)
  const take = await startTake(options)
  const done = take.stop()
  take.cancel()
  await done
  assert.equal(track.stop.mock.callCount(), 1)
  assert.equal(options.onEnd.mock.callCount(), 0)
})

test('denied permission produces a usable Korean message', async (t) => {
  const { options } = setup(t, { denied: true })
  await assert.rejects(startTake(options), /마이크 사용을 허용/)
})
