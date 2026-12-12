import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { importSources } from '../src/browser-sources.js'

const row = { id: 'movie-01', source: 'https://media.example.com/video.mp4?key=secret', start: 1, end: 2 }
const second = { ...row, id: 'anime-02' }
const known = new Set([row.id, second.id])
const list = (...rows) => new Blob([JSON.stringify(rows)])
const bytes = Buffer.from('000000206674797069736f6d', 'hex')
const response = (body = bytes, headers = {}) =>
  new Response(body, { headers: { 'content-type': 'video/mp4', ...headers } })

function mockMedia(t, samples = new Float32Array(48000).fill(0.1)) {
  const urls = []
  const revoked = []
  t.mock.method(URL, 'createObjectURL', (blob) => {
    assert.equal(blob.type, 'video/mp4')
    const url = 'blob:fixture/' + urls.length
    urls.push(url)
    return url
  })
  t.mock.method(URL, 'revokeObjectURL', (url) => revoked.push(url))
  t.mock.method(globalThis, 'fetch', async () => response())
  globalThis.document = {
    createElement: () => ({
      videoWidth: 640,
      videoHeight: 360,
      duration: 3,
      set src(value) {
        queueMicrotask(() => {
          this.onloadedmetadata()
          this.oncanplay()
        })
      },
      removeAttribute() {},
      load() {},
    }),
  }
  globalThis.OfflineAudioContext = class {
    async decodeAudioData() {
      return { getChannelData: () => samples }
    }
  }
  t.after(() => {
    delete globalThis.document
    delete globalThis.OfflineAudioContext
  })
  return { urls, revoked }
}

test('the entire manifest is validated before making any request', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail())
  for (const source of [
    'http://public.example/a.mp4',
    'https://www.youtube.com/watch?v=test',
    'https://youtu.be/abc',
    'https://127.0.0.1/v.mp4',
    'https://u:p@media.example/a.mp4',
    'https://media.example/watch?v=123',
    'https://media.example/v.mp4#x',
  ]) {
    await assert.rejects(importSources(list(row, { ...second, source }), known), /HTTPS/)
  }
  for (const invalid of [
    { id: 'nope' },
    { id: row.id },
    { sha256: '1234' },
    { start: -1 },
    { end: 1.1 },
    { end: 11.1 },
  ]) {
    await assert.rejects(importSources(list(row, { ...second, ...invalid }), known))
  }
  await assert.rejects(importSources(list(null), known), /ID/)
  await assert.rejects(importSources(list(), known), /1~90/)
  await assert.rejects(importSources(new Blob(['not JSON']), known), /JSON/)
  assert.equal(fetch.mock.callCount(), 0)
})

test('verified downloads preserve order, progress and session-only URLs', async (t) => {
  const { urls, revoked } = mockMedia(t)
  const progress = []
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const clips = await importSources(list({ ...row, sha256 }, second), known, (n, total) =>
    progress.push([n, total]),
  )
  assert.deepEqual(progress, [
    [1, 2],
    [2, 2],
  ])
  assert.deepEqual(
    clips,
    [row, second].map(({ id, start, end }, i) => ({ id, start, end, file: urls[i], duration: 1 })),
  )
  assert.equal(revoked.length, 0)
  assert.equal(fetch.mock.callCount(), 2)
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, row.source)
  assert.equal(options.credentials, 'omit')
  assert.equal(options.referrerPolicy, 'no-referrer')
  assert.equal(options.redirect, 'error')
  assert.equal(options.mode, 'cors')
})

test('rejects HTML, mislabeled files, size overflows, checksum failures and truncated audio', async (t) => {
  const { urls, revoked } = mockMedia(t)
  for (const [body, headers] of [
    [bytes, { 'content-type': 'text/html' }],
    ['not an mp4', {}],
    [bytes, { 'content-length': String(17 * 1024 ** 2) }],
    [new Uint8Array(16 * 1024 ** 2 + 1), {}],
  ]) {
    fetch.mock.mockImplementationOnce(async () => response(body, headers))
    await assert.rejects(importSources(list(row), known), /movie-01/)
  }
  await assert.rejects(importSources(list({ ...row, sha256: 'a'.repeat(64) }), known), /SHA-256/)
  assert.equal(urls.length, 0)
  await assert.rejects(importSources(list({ ...row, end: 3.1 }), known), /구간/)
  assert.deepEqual(urls, revoked)
})

test('detects silent target audio even with sound outside the requested interval', async (t) => {
  const samples = new Float32Array(48000).fill(0.1)
  samples.fill(0, 16000, 32000)
  const { urls, revoked } = mockMedia(t, samples)
  await assert.rejects(importSources(list({ ...row, start: 0, end: 1 }, second), known), /소리/)
  assert.equal(urls.length, 2)
  assert.deepEqual(urls, revoked)
})

test('an abort during decoding revokes every URL, including the current clip', async (t) => {
  const { urls, revoked } = mockMedia(t)
  const controller = new AbortController()
  t.mock.method(OfflineAudioContext.prototype, 'decodeAudioData', async () => {
    controller.abort()
    return new Promise(() => {})
  })
  await assert.rejects(importSources(list(row, second), known, undefined, controller.signal), {
    name: 'AbortError',
  })
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(urls, revoked)
})

test('network failure does not expose signed URL parameters', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    throw new Error(url)
  })
  await assert.rejects(
    importSources(list(row), known),
    (e) => e.message.includes(row.id) && !e.message.includes('secret'),
  )
})
