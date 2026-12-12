import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startTake } from '../src/voice.js'

function setup(t, { amplitude = 0.4, fault } = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] })
  let frame = 0
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const tick = (ms) => {
    // Advance each meter interval individually, including its wall clock.
    while (ms > 0) {
      const step = Math.min(ms, 40)
      now += step
      t.mock.timers.tick(step)
      ms -= step
    }
  }
  const track = { stop: t.mock.fn() }
  const close = t.mock.fn(async () => {})
  const onEnd = t.mock.fn()
  const options = { duration: 2, onEnd, onLevel: t.mock.fn() }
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
        if (fault === 'denied') throw new DOMException('denied', 'NotAllowedError')
        return { getTracks: () => [track] }
      },
    },
  })
  mockGlobal(
    'MediaRecorder',
    class {
      start() {
        if (fault === 'start') throw new Error('recorder unavailable')
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
        if (fault === 'timeout') return
        queueMicrotask(() => {
          if (fault === 'hardware') this.onerror()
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
      close = close
      createAnalyser() {
        return {
          getFloatTimeDomainData(samples) {
            if (fault === 'meter') throw new Error('meter disconnected')
            samples.fill(Array.isArray(amplitude) ? (amplitude[frame] ?? 0) : amplitude)
            frame++
          },
        }
      }
      createMediaStreamSource() {
        return { connect() {} }
      }
    },
  )
  t.after(() => {
    for (const call of onEnd.mock.calls) URL.revokeObjectURL(call.arguments[0].url)
  })
  return { track, close, options, tick, result: () => onEnd.mock.calls[0].arguments[0] }
}

test('double stop releases the mic and meter once and returns a local recording for scoring', async (t) => {
  const { track, close, options, tick, result } = setup(t)
  const take = await startTake(options)
  tick(400)
  await Promise.all([take.stop(), take.stop()])
  tick(12000)
  assert.equal(track.stop.mock.callCount(), 1)
  assert.equal(close.mock.callCount(), 1)
  assert.equal(options.onEnd.mock.callCount(), 1)
  assert.equal(options.onLevel.mock.callCount(), 10)
  assert.ok(options.onLevel.mock.calls.every(({ arguments: [level] }) => level > 0 && level <= 1))
  const { score, silent, blob, url } = result()
  assert.equal(score, null)
  assert.equal(silent, false)
  assert.equal(blob.type, 'audio/webm')
  assert.match(url, /^blob:/)
  assert.equal(await (await fetch(url)).text(), 'audio')
})

test('timing excludes low-energy edges and isolated clicks but keeps internal pauses', async (t) => {
  const edge = Array(10).fill(0.01)
  const voice = Array(10).fill(0.3)
  const amplitude = [0.5, ...edge, ...voice, ...edge, ...voice, ...edge, 0.5]
  const { options, tick, result } = setup(t, { amplitude })
  const take = await startTake(options)
  tick(amplitude.length * 40)
  await take.stop()
  assert.equal(result().seconds, 2.08)
  assert.equal(result().speechSeconds, 1.2)
  assert.equal(result().score, null)
})

for (const [name, inputs, ms] of [
  ['quiet speech', { amplitude: 0.0002 }, 1000],
  ['one faint reading', { amplitude: [0, 0, 0.00001] }, 400],
  ['an interrupted meter', { fault: 'meter' }, 1000],
  ['too few samples', { amplitude: 0 }, 80],
]) {
  test(name + ' still goes to the waveform model', async (t) => {
    const { options, tick, result } = setup(t, inputs)
    const take = await startTake(options)
    tick(ms)
    await take.stop()
    assert.equal(result().silent, false)
    assert.equal(result().score, null)
    assert.equal(result().speechSeconds, ms / 1000)
    assert.ok(result().blob.size > 0)
  })
}

test('auto-stop at ten seconds releases the mic and scores digital silence as zero', async (t) => {
  const { options, track, tick } = setup(t, { amplitude: 0 })
  const done = new Promise((resolve) => {
    options.onEnd = resolve
  })
  await startTake(options)
  tick(9999)
  assert.equal(track.stop.mock.callCount(), 0)
  tick(1)
  assert.equal(track.stop.mock.callCount(), 1)
  const { silent, score, url, speechSeconds } = await done
  URL.revokeObjectURL(url)
  assert.equal(silent, true)
  assert.equal(score, 0)
  assert.equal(speechSeconds, 0)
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

test('cancelling an active take clears its deadline and releases capture resources', async (t) => {
  const { options, track, close, tick } = setup(t)
  const take = await startTake(options)
  take.cancel()
  take.cancel()
  tick(20000)
  await take.stop()
  assert.equal(track.stop.mock.callCount(), 1)
  assert.equal(close.mock.callCount(), 1)
  assert.equal(options.onEnd.mock.callCount(), 0)
})

for (const fault of ['hardware', 'timeout']) {
  test('recorder ' + fault + ' failure never yields a scored or playable take', async (t) => {
    const { options, tick, result } = setup(t, { amplitude: 0, fault })
    const take = await startTake(options)
    tick(400)
    const done = take.stop()
    tick(3000)
    await done
    assert.equal(result().score, null)
    assert.equal(result().url, '')
    assert.match(result().error, /다시 녹음/)
    assert.equal(options.onEnd.mock.callCount(), 1)
  })
}

test('denied permission produces a usable Korean message and closes the meter', async (t) => {
  const { options, close } = setup(t, { fault: 'denied' })
  await assert.rejects(startTake(options), /마이크 사용을 허용/)
  assert.equal(close.mock.callCount(), 1)
})

test('a recorder start failure releases the acquired track', async (t) => {
  const { track, options, close } = setup(t, { fault: 'start' })
  await assert.rejects(startTake(options), /녹음을 시작할 수 없어요/)
  assert.equal(track.stop.mock.callCount(), 1)
  assert.equal(close.mock.callCount(), 1)
})
