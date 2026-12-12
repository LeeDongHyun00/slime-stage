import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { memoryBucket, partyDevPlugin } from '../art/party-dev.mjs'

test('a create and two simultaneous updates never accept a stale room version', async () => {
  const bucket = memoryBucket()
  const key = 'rooms/ABC123'
  const absent = { onlyIf: { etagDoesNotMatch: '*' } }
  assert.equal(await bucket.get(key), null)
  const first = await bucket.put(key, '{"turn":0}', absent)
  assert.equal(await bucket.put(key, 'duplicate', absent), null)
  const prior = { onlyIf: { etagMatches: first.etag } }
  const [winner, loser] = await Promise.all([
    bucket.put(key, '{"turn":1}', prior),
    bucket.put(key, '{"turn":2}', prior),
  ])
  assert.notEqual(winner.etag, first.etag)
  assert.equal(loser, null)
  const current = await bucket.get(key)
  assert.deepEqual(await current.json(), { turn: 1 })
  assert.equal(await current.text(), '{"turn":1}')
  await bucket.delete(key)
  assert.equal(await bucket.put(key, 'ghost', prior), null)
})

test('voice bytes are copied, listed by prefix, and removed as a batch', async () => {
  const bucket = memoryBucket()
  const voice = new Uint8Array([0, 127, 255])
  await bucket.put('takes/2', voice)
  await bucket.put('takes/1', voice.buffer)
  await bucket.put('rooms/ABC123', '{}')
  voice.fill(1)
  const { objects, truncated } = await bucket.list({ prefix: 'takes/', limit: 1 })
  assert.equal(truncated, true)
  assert.deepEqual(
    objects.map((o) => o.key),
    ['takes/1'],
  )
  assert.ok(objects[0].uploaded instanceof Date)
  const take = await bucket.get('takes/1')
  assert.deepEqual([...new Uint8Array(await take.arrayBuffer())], [0, 127, 255])
  const response = new Response((await bucket.get('takes/2')).body)
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [0, 127, 255])
  await bucket.delete(['takes/1', 'takes/2'])
  assert.deepEqual(
    (await bucket.list()).objects.map((o) => o.key),
    ['rooms/ABC123'],
  )
})

// Run the Connect handler on in-process streams without opening a socket.
function middleware(hook, worker) {
  let run
  partyDevPlugin(async () => worker)[hook]({
    middlewares: {
      use: (handler) => {
        run = handler
      },
    },
  })
  return async (url, chunks = [], headers = {}) => {
    const req = Object.assign(Readable.from(chunks), {
      socket: {},
      headers: { host: 'localhost:3000', ...headers },
      method: chunks.length ? 'POST' : 'GET',
      url,
    })
    const result = {}
    const res = {
      writeHead(status, headers) {
        Object.assign(result, { status, headers })
      },
      end(body) {
        result.body = body
      },
    }
    await run(req, res, (error) => {
      if (error) throw error
      result.next = true
    })
    return result
  }
}

for (const hook of ['configureServer', 'configurePreviewServer']) {
  test(hook + ' forwards requests, headers and audio while leaving other routes untouched', async () => {
    const invoke = middleware(hook, {
      async fetch(req, env, ctx) {
        assert.equal(req.url, 'http://localhost:3000/api/room/ABC123?stage=1')
        assert.equal(req.headers.get('authorization'), 'Bearer test')
        if (req.method === 'POST') {
          await env.BUCKET.put('take', await req.arrayBuffer())
          ctx.waitUntil(Promise.resolve())
          return new Response(null, { status: 204 })
        }
        const take = await env.BUCKET.get('take')
        return new Response(take.body, { headers: { 'content-type': 'audio/wav' } })
      },
    })
    const path = '/api/room/ABC123?stage=1'
    const auth = { authorization: 'Bearer test' }
    const post = await invoke(path, [Buffer.of(0, 255), Buffer.of(1, 3)], auth)
    assert.equal(post.status, 204)
    const result = await invoke(path, [], auth)
    assert.equal(result.headers['content-type'], 'audio/wav')
    assert.deepEqual(result.body, Buffer.of(0, 255, 1, 3))
    assert.deepEqual(await invoke('/api/roommates'), { next: true })
    assert.deepEqual(await invoke('/'), { next: true })
  })
}

test('the local adapter rejects both declared and streamed bodies over 1 MiB before dispatch', async () => {
  const invoke = middleware('configureServer', { fetch: () => assert.fail('oversized body reached worker') })
  const limit = 1024 * 1024
  const path = '/api/room/upload'
  assert.equal((await invoke(path, [], { 'content-length': String(limit + 1) })).status, 413)
  assert.equal((await invoke(path, [Buffer.alloc(limit), Buffer.of(1)])).status, 413)
})
