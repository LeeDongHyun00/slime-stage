import assert from 'node:assert/strict'
import test from 'node:test'
import { speechWindow, planDub } from '../src/dub-timing.js'

function close(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be close to ${expected}`)
}

function waveform(rate, duration, intervals) {
  return Float32Array.from({ length: rate * duration }, (_, i) => {
    const t = i / rate
    const speaking = intervals.some(([start, end]) => start <= t && t < end)
    const room = 0.025 + 0.012 * Math.sin(2 * Math.PI * 45 * t)
    return room + (speaking ? 0.18 * Math.sin(2 * Math.PI * 420 * t) : 0)
  })
}

for (const rate of [16000, 44100, 48000]) {
  test(`locates speech at ${rate} Hz, retaining a pause and ignoring rumble and taps`, () => {
    const samples = waveform(rate, 3, [
      [0.5, 1.1],
      [1.9, 2.35],
    ])
    samples[5] = 1
    samples[samples.length - 10] = 1
    const result = speechWindow(samples, rate)
    close(result.start, 0.5, 0.025)
    close(result.end, 2.35, 0.025)
  })
}

test('an isolated click, steady hum, silence and very short audio are uncertain', () => {
  const click = new Float32Array(24000)
  click[1500] = 0.9
  assert.equal(speechWindow(click, 16000), null)
  assert.equal(speechWindow(waveform(16000, 2, []), 16000), null)
  assert.equal(speechWindow(new Float32Array(16000), 16000), null)
  assert.equal(speechWindow(new Float32Array(10), 16000), null)
})

test('waiting for the scene and stopping late do not turn background sound into extra words', () => {
  const rate = 16000
  const scene = waveform(rate, 3, [
    [0.5, 1.1],
    [1.9, 2.35],
  ])
  for (let i = 0; i < scene.length; i++) scene[i] += 0.025 * Math.sin((2 * Math.PI * 750 * i) / rate)
  const late = new Float32Array(rate * 8)
  late.set(scene, rate)
  const reference = speechWindow(scene, rate)
  const voice = speechWindow(late, rate)
  close(reference.start, 0.5, 0.025)
  close(voice.start - reference.start, 1, 0.025)
  close(voice.end - reference.end, 1, 0.025)
})

const sceneTime = (plan, t) => plan.at + (t - plan.from) / plan.rate

test('fits a late recording to both ends of the actual dialogue and keeps soft edges', () => {
  const voice = { start: 1.6, end: 4.9 }
  const reference = { start: 0.8, end: 3.8 }
  const plan = planDub({ duration: 9, voice, reference, clipLength: 4.9, captureOffset: 0.55 })
  close(sceneTime(plan, voice.start), reference.start)
  close(sceneTime(plan, voice.end), reference.end)
  close(plan.rate, 1.1)
  assert.ok(plan.from < voice.start && plan.to > voice.end && plan.to < 5.1)
})

test('an embed keeps a natural pause after buffering and does not stretch to the full cue', () => {
  const voice = { start: 2.8, end: 5.8 }
  const plan = planDub({ duration: 9, voice, reference: null, clipLength: 7, captureOffset: 2 })
  close(sceneTime(plan, voice.start), 0.8)
  close(sceneTime(plan, voice.end), 3.8)
  assert.equal(plan.rate, 1)
})

test('an early speaker is heard from frame one even if video startup took longer', () => {
  const voice = { start: 0.5, end: 1.6 }
  const plan = planDub({ duration: 4, voice, clipLength: 3, captureOffset: 1.5 })
  close(sceneTime(plan, voice.start), 0)
  assert.ok(plan.from >= 0 && plan.to <= 4)
})

test('partial caption boundaries do not invent a target pace', () => {
  const voice = { start: 2.5, end: 4.5 }
  const args = { duration: 5, voice, clipLength: 6, captureOffset: 1 }
  const first = planDub({ ...args, reference: { start: 0.4 } })
  close(sceneTime(first, voice.start), 0.4)
  assert.equal(first.rate, 1)
  const last = planDub({ ...args, reference: { end: 3 } })
  close(sceneTime(last, voice.end), 3)
  assert.equal(last.rate, 1)
  const unhurried = planDub({ ...args, reference: { end: 5.8 } })
  close(sceneTime(unhurried, voice.start), 1.5)
  assert.equal(unhurried.rate, 1)
})

test('a late phrase is shifted inside the scene without clipping its end', () => {
  const voice = { start: 2.8, end: 5.2 }
  const plan = planDub({ duration: 6, voice, clipLength: 3, captureOffset: 0.5 })
  close(sceneTime(plan, voice.end), 3)
  assert.equal(plan.rate, 1)
  assert.ok(plan.to >= voice.end)
})

test('bounds the rate even when a phrase is much faster or slower than the original', () => {
  const reference = { start: 0.25, end: 2.25 }
  for (const end of [0.8, 9]) {
    const voice = { start: 0.3, end }
    const plan = planDub({ duration: 10, voice, reference, clipLength: 3 })
    assert.ok(plan.rate >= 0.9 && plan.rate <= 1.2)
    assert.ok(plan.at >= 0 && plan.from >= 0)
    assert.ok(plan.from <= voice.start && plan.to >= voice.end && plan.to <= 10)
  }
})

test('no confident speech boundaries keeps the recording and handles missing playback clocks', () => {
  assert.deepEqual(planDub({ duration: 2, clipLength: 2.2, captureOffset: 0.3 }), {
    from: 0,
    to: 2,
    at: 0,
    rate: 1,
  })
  assert.deepEqual(
    planDub({
      duration: 3,
      voice: null,
      reference: { start: 0.9, end: 5.81 },
      clipLength: 7,
      captureOffset: 1.2,
    }),
    {
      from: 0,
      to: 3,
      at: 0.9,
      rate: 1,
    },
  )
  assert.deepEqual(planDub({ duration: 2, clipLength: NaN, captureOffset: 3 }), {
    from: 0,
    to: 2,
    at: 0,
    rate: 1,
  })
})
