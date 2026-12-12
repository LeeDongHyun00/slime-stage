import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clips, films, available, pickStages } from '../src/clips.js'
import { features, acousticScore } from '../src/scoring/acoustic.js'

test('90 practice lines have a documented phrase and an audio reference', () => {
  assert.equal(clips.length, 90)
  assert.equal(clips.filter((c) => c.lang === 'ja').length, 26)
  assert.equal(new Set(clips.map((c) => c.id)).size, 90)
  for (const genre of [1, 2, 3]) {
    const rows = clips.filter((c) => c.genre === genre)
    assert.equal(rows.length, 30)
    assert.equal(new Set(rows.map((c) => c.title)).size, 30)
    for (const c of rows) {
      assert.ok(c.verified && c.source.startsWith('https://'))
      assert.ok(c.video.startsWith('https://'))
      if (c.lang === 'ja') {
        assert.equal(c.genre, 1)
        assert.doesNotMatch(c.line, /[가-힣]/)
        assert.match(c.line, /[ぁ-ヺ一-龥]/)
        assert.match(c.reading, /[가-힣]/)
        assert.match(c.searchLine, /[가-힣]/)
        if (c.excerpt?.timed) assert.equal(c.excerpt.language, 'ja')
      } else assert.match(c.line, /[가-힣]/)
      assert.ok(c.duration > 0 && c.duration < 9)
      const file = readFileSync('public/' + c.file)
      assert.ok(file.includes('mp4a'), c.id)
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

test('built-in video rounds have distinct corresponding film references', () => {
  for (const genre of [1, 2, 3]) {
    assert.ok(available(genre).length >= 5)
    for (const { excerpt, original } of available(genre)) {
      if (original) continue
      assert.equal(excerpt.timed, true)
      assert.match(excerpt.id, /^[a-zA-Z0-9_-]{11}$/)
      assert.ok(excerpt.start >= 0 && excerpt.end > excerpt.start && excerpt.end - excerpt.start <= 40)
      assert.ok(excerpt.channel && excerpt.evidence)
    }
  }
  assert.equal(films.length, 5)
  for (const c of films) {
    assert.ok(c.original && c.credit && c.licenseURL && c.translation)
    assert.ok(c.end - c.start < 10)
    const data = readFileSync('public/' + c.file)
    assert.ok(data.includes('avc1') && data.includes('mp4a'))
  }
  for (let n = 1; n <= 5; n++) assert.equal(pickStages(1, n, clips[0])[0], clips[0])
})
