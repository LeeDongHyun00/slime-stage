import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scoreText, startTake } from '../src/voice.js'

test('matching ignores punctuation, compatibility glyphs, spacing and letter case', () => {
  assert.equal(scoreText('HeLLo, WORLD!', 'Ｈello world', 2, 2), 100)
  assert.equal(scoreText('안녕친구'.normalize('NFD'), '안녕, 친구!', 1, 1), 100)
  assert.equal(scoreText('こんにちは！', 'こんにちは', 2, 2), 100)
})

test('Korean spelling is scored by syllables and jamo, including final consonants', () => {
  assert.equal(scoreText('ㅎㅏㄴㄱㅡㄹ', '한글', 2, 2), 100)
  assert.equal(scoreText('ㅇㅏㄴ ㄴㅕㅇ', '안녕!', 2, 2), 100)
  // One changed vowel in two syllables leaves five out of six jamo intact.
  assert.equal(scoreText('안뇽', '안녕', 2, 2), 70)
  assert.equal(scoreText('토끼', '안녕', 2, 2), 0)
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
  let frame = 0
  t.mock.method(performance, 'now', () => frame * 40)
  const track = { stop: t.mock.fn() }
  const recognition = {}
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
        return {
          getFloatTimeDomainData(samples) {
            samples.fill(Array.isArray(amplitude) ? (amplitude[frame] ?? 0) : amplitude)
            frame++
          },
        }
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
          recognition.lang = this.lang
          recognition.maxAlternatives = this.maxAlternatives
          this.onresult({ results: [[{ transcript: 'bad' }]] })
        }
        stop() {
          queueMicrotask(() => {
            const choices = recognize === true ? [['Good'], ['morning!']] : recognize
            const results = choices.map((parts) => parts.map((transcript) => ({ transcript })))
            this.onresult({ results })
            this.onend()
          })
        }
      },
    )
  t.after(() => {
    for (const call of onEnd.mock.calls) URL.revokeObjectURL(call.arguments[0].url)
  })
  return { track, options, recognition }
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

test('Korean alternatives are matched across segments without retaining earlier hypotheses', async (t) => {
  const { options, recognition } = setup(t, {
    recognize: [
      ['몰라', '놀자', '안녕'],
      ['고양이', '친구', '파도'],
      ['잘했어', '반가워!'],
    ],
  })
  const target = '안녕 친구 반가워'
  const take = await startTake({ ...options, lang: 'ko-KR', target })
  t.mock.timers.tick(2000)
  await take.stop()
  assert.equal(recognition.lang, 'ko-KR')
  assert.equal(recognition.maxAlternatives, 5)
  const [{ transcript, score }] = options.onEnd.mock.calls[0].arguments
  assert.equal(transcript, '안녕 친구 반가워!')
  assert.equal(score, 100)
})

test('timing excludes low-energy edges and isolated clicks but keeps internal pauses', async (t) => {
  const edge = Array(10).fill(0.01)
  const voice = Array(10).fill(0.3)
  const amplitude = [0.5, ...edge, ...voice, ...edge, ...voice, ...edge, 0.5]
  const { options } = setup(t, { amplitude, recognize: [['안녕 친구']] })
  const take = await startTake({ ...options, lang: 'ko-KR', target: '안녕 친구', duration: 1.2 })
  t.mock.timers.tick(amplitude.length * 40)
  await take.stop()
  const [{ seconds, speechSeconds, score }] = options.onEnd.mock.calls[0].arguments
  assert.equal(seconds, 2.08)
  assert.equal(speechSeconds, 1.2)
  assert.equal(score, 100)
})

test('sound alone earns no points and exposes the recorded blob for local recognition', async (t) => {
  const { options } = setup(t)
  const take = await startTake(options)
  t.mock.timers.tick(400)
  await take.stop()
  assert.ok(options.onLevel.mock.calls.some((call) => call.arguments[0] > 0))
  const [{ score, silent, url, blob, speechSeconds }] = options.onEnd.mock.calls[0].arguments
  assert.ok(url)
  assert.equal(await blob.text(), 'audio')
  assert.equal(blob.type, 'audio/webm')
  assert.equal(speechSeconds, 0.4)
  assert.equal(score, null)
  assert.equal(silent, false)
})

test('a stale recognition result cannot award points to a silent clip', async (t) => {
  const { options } = setup(t, { amplitude: 0, recognize: true })
  const take = await startTake(options)
  t.mock.timers.tick(2000)
  await take.stop()
  const [{ score, silent, speechSeconds, transcript }] = options.onEnd.mock.calls[0].arguments
  assert.equal(silent, true)
  assert.equal(score, 0)
  assert.equal(speechSeconds, 0)
  assert.equal(transcript, '')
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
