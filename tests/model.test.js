import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trim, frontend } from '../src/scoring/frontend.js'
import { representation } from '../src/scoring/alignment.js'
import { evaluate } from '../src/scoring/score.js'

test('audio frontend ignores silence, a steady tone and isolated clicks', () => {
  const x = new Float32Array(16000)
  assert.equal(trim(x).length, 0)
  x[200] = 0.7
  assert.equal(trim(x).length, 0)
  assert.equal(
    trim(Float32Array.from(x, (_, i) => 0.2 * Math.sin((2 * Math.PI * 440 * i) / 16000))).length,
    0,
  )
  const quiet = new Float32Array(16000 * 36)
  const voice = Float32Array.from(x, (_, i) => (0.45 + 0.4 * Math.sin(0.0018 * i)) * Math.sin(0.07 * i))
  quiet.set(voice, 16000 * 32)
  const short = trim(quiet)
  assert.ok(short.length < 19000 && short.length >= 16000)
  const { mel, energy } = frontend(short)
  assert.equal(mel.length, 80 * (energy.length + 30) * 2)
  assert.ok(mel.every(Number.isFinite))
})

function utterance(repeats, reverse = false) {
  const n = 48 * repeats
  const layer = Float32Array.from({ length: n * 384 }, (_, i) => {
    const step = Math.floor(i / (384 * repeats))
    return Math.sin((reverse ? 48 - step : step) * ((i % 384) + 1) * 0.037)
  })
  const energy = Float32Array.from({ length: n }, (_, i) => 0.5 + 0.4 * Math.sin((i * 0.25) / repeats))
  return representation(energy, layer, layer)
}
test('scoring compares order and tempo, and penalizes severely different durations', () => {
  const a = utterance(1)
  const exact = evaluate(a, a)
  assert.equal(exact.score, 100)
  assert.deepEqual(exact.details, { match: 100, rhythm: 100, pace: 100 })
  assert.equal(evaluate(a, utterance(2)).details.pace, 50)
  assert.ok(evaluate(a, utterance(3)).score < 65)
  assert.ok(evaluate(a, utterance(1, true)).score < 30)
  assert.throws(() => representation(new Float32Array(7), [], []))
})
