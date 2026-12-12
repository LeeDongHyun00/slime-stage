import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clips, pickStages } from '../src/clips.js'
import { features, acousticScore } from '../src/compare.js'

test('90 Korean practice videos have a documented phrase, audio and video tracks', () => {
  assert.equal(clips.length, 90)
  assert.equal(new Set(clips.map((c) => c.id)).size, 90)
  for (const genre of [1, 2, 3]) {
    const rows = clips.filter((c) => c.genre === genre)
    assert.equal(rows.length, 30)
    assert.equal(new Set(rows.map((c) => c.title)).size, 30)
    for (const c of rows) {
      assert.ok(c.verified && c.source.startsWith('https://'))
      assert.ok(c.video.startsWith('https://'))
      assert.match(c.line, /[가-힣]/)
      assert.ok(c.duration > 0 && c.duration < 9)
      const file = readFileSync('public/' + c.file)
      assert.ok(file.includes('avc1') && file.includes('mp4a'), c.id)
    }
  }
})

test('each game respects genre and draws distinct works', () => {
  for (const genre of [0, 1, 2, 3]) {
    for (let n = 1; n <= 5; n++) {
      const draw = pickStages(genre, n)
      assert.equal(new Set(draw.map((c) => c.title)).size, n)
      if (genre) assert.ok(draw.every((c) => c.genre === genre))
    }
  }
})
test('time alignment ignores quiet edges and microphone gain, rejects silence', () => {
  const source = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i * 0.1 + i * i * 0.00001) * 0.2)
  const padded = new Float32Array(21000)
  padded.set(
    source.map((x) => x * 0.5),
    3200,
  )
  const a = features(source)
  assert.ok(acousticScore(a, features(padded)) > 90)
  assert.equal(acousticScore(a, features(new Float32Array(16000))), 0)
  assert.ok(acousticScore(a, features(source.reverse())) < 30)
})
