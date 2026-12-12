import assert from 'node:assert/strict'
import test from 'node:test'
import { memoryBucket } from '../art/party-dev.mjs'
import worker from '../worker/index.js'

const key = (i) => i.toString(16).padStart(64, '0')
const profile = (i) => ({ name: '슬라임' + i, animal: i % 3, color: i % 6 })
const details = { match: 89, pace: 93, rhythm: 81 }

// One quarter of a second of mono, signed 16-bit little-endian PCM at 16 kHz.
function wav(value) {
  const bytes = Buffer.alloc(8044, value)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(16000, 24)
  bytes.writeUInt32LE(32000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(bytes.length - 44, 40)
  return bytes
}

// In-memory reads normally finish between crypto callbacks. Force all callers
// to start from one ETag, exercising the Worker's actual retry/cleanup logic.
function raceReads(t, bucket, count) {
  if (count < 2) return
  const read = bucket.get.bind(bucket)
  const barrier = Promise.withResolvers()
  const hook = t.mock.method(bucket, 'get', async (path) => {
    const current = await read(path)
    if (!path.startsWith('rooms/')) return current
    if (--count === 0) {
      hook.mock.restore()
      barrier.resolve()
    }
    await barrier.promise
    return current
  })
}

async function setup(t, count = 2, rounds = 1) {
  const bucket = memoryBucket()
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let code
  async function call(i, action, payload = {}, status = 200, bytes) {
    const info = JSON.stringify({ code, game: 1, stage: 0, ...payload })
    const headers = { 'Content-Type': bytes ? 'audio/wav' : 'application/json' }
    if (i !== null) headers['X-Player-Key'] = key(i)
    if (bytes) headers['X-Stage-Info'] = info
    const req = new Request('https://example.test/api/room/' + action, {
      method: 'POST',
      headers,
      body: bytes ?? info,
    })
    const jobs = []
    const res = await worker.fetch(req, { BUCKET: bucket }, { waitUntil: (task) => jobs.push(task) })
    await Promise.all(jobs)
    assert.equal(res.status, status, 'player ' + i + ' requested ' + action)
    assert.match(res.headers.get('cache-control'), /no-store/)
    if (res.ok && action === 'audio') {
      assert.equal(res.headers.get('content-type'), 'audio/wav')
      return Buffer.from(await res.arrayBuffer())
    }
    const data = await res.json()
    if (!res.ok) assert.match(data.error, /[가-힣]/)
    return data
  }

  const created = await call(1, 'create', { ...profile(1), genre: 1, rounds })
  code = created.room.code
  assert.match(code, /^[A-Z0-9]{6}$/)
  assert.equal(created.room.host, created.me)
  const ids = [created.me]
  const players = Array.from({ length: count }, (_, i) => i + 1)
  raceReads(t, bucket, count - 1)
  const joined = await Promise.all(players.slice(1).map((i) => call(i, 'join', profile(i))))
  ids.push(...joined.map((result) => result.me))
  const state = async (i = 1) => (await call(i, 'state')).room
  const start = async () => {
    await call(1, 'start', { game: 0 })
    await Promise.all(players.map((i) => call(i, 'ready')))
    const room = await state()
    assert.equal(room.phase, 'countdown')
    assert.ok(room.startAt > now)
    now = room.startAt + 500
    return room
  }
  return {
    call,
    ids,
    code,
    start,
    state,
    bucket,
    setTime: (value) => {
      now = value
    },
    voices: async () => (await bucket.list({ prefix: 'voice/' })).objects.length,
  }
}

test('room API accepts concurrent joins, authenticates members and reserves controls for the host', async (t) => {
  const { call, ids, state } = await setup(t, 4)
  const initial = await state()
  assert.equal(initial.players.length, 4)
  assert.deepEqual(new Set(initial.players.map((p) => p.id)), new Set(ids))
  assert.equal(initial.players[0].id, ids[0])
  assert.ok(!JSON.stringify(initial).includes(key(1)))
  assert.equal((await call(2, 'join', profile(2))).room.players.length, 4)
  await call(null, 'state', {}, 401)
  await call(5, 'state', {}, 403)
  await call(5, 'join', profile(5), 409)
  await call(2, 'start', { game: 0 }, 409)
  await call(2, 'remove', { game: 0, target: ids[2] }, 409)
  await call(1, 'remove', { game: 0, target: ids[2] })
  await call(3, 'state', {}, 403)
  const { room } = await call(1, 'start', { game: 0 })
  assert.equal(room.phase, 'practice')
  assert.match(room.clipId, /^anime-/)
  assert.equal(room.clips, undefined)
  assert.equal((await state(2)).clipId, room.clipId)
  await call(5, 'join', profile(5), 409)
  await call(2, 'ready')
  await call(2, 'unready')
  assert.deepEqual((await state()).ready, [])
})

test('concurrent uploads unlock recordings and points in entry order only, then delete every file', async (t) => {
  const { call, ids, start, state, voices, bucket } = await setup(t, 4)
  const { players: order } = await start()
  const submit = (i) => call(i, 'take', { score: 70 + i, details }, 200, wav(i))
  await call(2, 'audio', { playerId: ids[0] }, 403)
  const { room: waiting } = await submit(4)
  assert.equal(waiting.phase, 'recording')
  assert.deepEqual(waiting.takes[ids[3]], { done: true })
  await call(1, 'audio', { playerId: ids[3] }, 403)
  // Two identical requests represent a retry after a lost response.
  raceReads(t, bucket, 4)
  await Promise.all([submit(3), submit(2), submit(1), submit(1)])
  assert.equal(await voices(), 4)
  await call(5, 'audio', { playerId: ids[0] }, 403)
  await call(2, 'next', { turn: 0, playerId: ids[0] }, 409)
  for (const [turn, { id }] of order.entries()) {
    const room = await state(2)
    assert.equal(room.phase, 'review')
    assert.equal(room.turn, turn)
    for (const [index, playerId] of ids.entries()) {
      const i = index + 1
      if (id === playerId) {
        assert.deepEqual(room.takes[id], { score: 70 + i, seconds: 0.25, details })
        assert.deepEqual(await call(2, 'audio', { playerId }), wav(i))
      } else {
        assert.deepEqual(room.takes[playerId], { done: true })
        await call(2, 'audio', { playerId }, 403)
      }
    }
    await call(1, 'next', { turn, playerId: id })
    await call(1, 'next', { turn, playerId: id }, 409)
  }
  const results = await state()
  assert.equal(results.phase, 'results')
  assert.deepEqual(results.takes, {})
  for (const [i, id] of ids.entries()) assert.equal(results.totals[id], 71 + i)
  assert.equal(await voices(), 0)
  await call(1, 'audio', { playerId: ids[0] }, 403)
  await call(1, 'again')
  await call(1, 'start')
  await call(2, 'ready', { game: 1 }, 409)
})

test('the next stage releases recordings, and leaving transfers the host role and closes an empty room', async (t) => {
  const { call, ids, state, start, voices } = await setup(t, 2, 2)
  const { clipId } = await start()
  await call(1, 'take', { score: 40 }, 200, wav(1))
  await call(2, 'take', { score: 80 }, 200, wav(2))
  await call(1, 'next', { turn: 0 })
  const { room } = await call(1, 'next', { turn: 1 })
  assert.equal(room.phase, 'practice')
  assert.equal(room.stage, 1)
  assert.notEqual(room.clipId, clipId)
  assert.equal(await voices(), 0)
  await call(2, 'audio', { playerId: ids[1] }, 403)
  await call(2, 'take', { score: 80 }, 409, wav(2))
  await call(1, 'leave')
  assert.equal((await state(2)).host, ids[1])
  await call(1, 'state', {}, 403)
  await call(2, 'leave')
  await call(2, 'state', {}, 404)
})

test('invalid recordings cannot be scored, silence and missed deadlines are worth zero', async (t) => {
  const { call, ids, start, state, setTime, voices } = await setup(t)
  const { deadline } = await start()
  await call(1, 'take', { score: 90 }, 400, Buffer.from('invalid wav'))
  await call(1, 'take', { score: 101 }, 400, wav(1))
  await call(1, 'take', { score: 90 }, 413, Buffer.alloc(704045))
  assert.equal(await voices(), 0)
  await call(1, 'take', { score: 90, details }, 200, wav(0))
  setTime(deadline)
  const review = await state()
  assert.deepEqual(review.takes[ids[0]], { seconds: 0.25, score: 0 })
  await call(1, 'next', { turn: 0 })
  assert.deepEqual((await state()).takes[ids[1]], { score: 0, seconds: 0, missed: true })
  await call(2, 'audio', { playerId: ids[1] }, 403)
  await call(1, 'next', { turn: 1 })
  assert.equal(await voices(), 0)
})

test('expired rooms reject requests and the next creation sweeps abandoned audio', async (t) => {
  const { call, start, setTime, bucket, code, ids, voices } = await setup(t)
  const { expires } = await start()
  await call(2, 'take', { score: 80 }, 200, wav(2))
  await call(1, 'take', { score: 65 }, 200, wav(1))
  assert.equal(await voices(), 2)
  setTime(expires)
  await call(1, 'state', {}, 404)
  await call(2, 'audio', { playerId: ids[0] }, 404)
  await call(3, 'join', profile(3), 404)
  await call(1, 'create', { ...profile(1), rounds: 2, genre: 0 })
  assert.equal(await voices(), 0)
  assert.equal(await bucket.get('rooms/' + code), null)
})

test('an inactive host can be replaced and their recording is removed as soon as they leave', async (t) => {
  const { call, ids, start, state, setTime, voices } = await setup(t)
  const { startAt } = await start()
  await call(1, 'take', { score: 68 }, 200, wav(1))
  await call(2, 'take', { score: 81 }, 200, wav(2))
  setTime(startAt + 61000)
  assert.equal((await state(2)).host, ids[1])
  await call(1, 'next', { turn: 0 }, 409)
  await call(1, 'leave')
  assert.equal(await voices(), 1)
  await call(1, 'audio', { playerId: ids[1] }, 403)
  assert.deepEqual(await call(2, 'audio', { playerId: ids[1] }), wav(2))
  await call(2, 'leave')
  assert.equal(await voices(), 0)
})
