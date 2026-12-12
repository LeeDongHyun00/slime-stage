import assert from 'node:assert/strict'
import { test } from 'node:test'
import excerpts from '../src/excerpts.json' with { type: 'json' }

test('solo dubbing cues are absolute caption times inside a verified video excerpt', () => {
  for (const [id, scene] of Object.entries(excerpts)) {
    const { start, end, speechStart, speechEnd } = scene
    for (const key of ['speechStart', 'speechEnd']) {
      if (!Object.hasOwn(scene, key)) continue
      assert.equal(scene.timed, true, id)
      assert.ok(Number.isFinite(scene[key]) && scene[key] >= start && scene[key] <= end, id)
      const times = scene.evidence.split('http')[0].match(/\d+(?:\.\d+)?/g) || []
      assert.ok(times.map(Number).includes(scene[key]), id + ' must have a documented ' + key)
    }
    if (scene.timed) assert.ok((speechStart ?? start) < (speechEnd ?? end), id)
  }
})

test('caption starts, final words and unrelated neighbouring lines remain distinct', () => {
  assert.equal(excerpts['anime-01'].speechStart, 302.919)
  assert.equal(excerpts['anime-01'].speechEnd, 307.81)
  assert.equal(excerpts['anime-22'].speechEnd, undefined) // 20.119 starts the last word.
  assert.equal(excerpts['drama-13'].speechStart, undefined) // First word obscured by music.
  assert.equal(excerpts['drama-13'].speechEnd, 360.97)
  assert.equal(excerpts['movie-24'].speechStart, undefined) // Caption includes the preceding phrase.
})
