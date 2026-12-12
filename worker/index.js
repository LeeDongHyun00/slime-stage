import { newRoom, update } from './state.js'
import { available } from '../src/clips.js'

const ttl = 60 * 60 * 1000
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const common = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const reply = (data, status = 200) => Response.json(data, { status, headers: common })
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296
const codeOf = () => Array.from({ length: 6 }, () => alphabet[Math.floor(random() * 32)]).join('')
const numeric = (n, max) => Number.isInteger(n) && n >= 0 && n <= max
const recordings = (room) =>
  Object.values(room.takes)
    .map((t) => t.file)
    .filter(Boolean)
const roomPath = (code) => 'rooms/' + code
class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
function requireValue(condition, message, status = 400) {
  if (!condition) throw new Problem(status, message)
}

async function memberId(request) {
  const key = request.headers.get('X-Player-Key')
  requireValue(key && /^[a-f0-9]{64}$/.test(key), '참가 정보를 확인해 주세요.', 401)
  // The secret never goes into the invite URL or the stored player list.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return [...new Uint8Array(digest, 0, 16)].map((n) => n.toString(16).padStart(2, '0')).join('')
}

function profile(id, { name, animal, color }) {
  requireValue(
    typeof name === 'string' &&
      name.trim().length &&
      name.length <= 12 &&
      !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name),
    '이름을 12자 이내로 정해 주세요.',
  )
  requireValue(numeric(animal, 2) && numeric(color, 5), '슬라임과 색깔을 골라 주세요.')
  return { id, name: name.trim(), animal, color }
}

function selectClips(room) {
  const pool = available(room.genre)
  const clips = []
  while (pool.length && clips.length < room.rounds) {
    const [entry] = pool.splice(Math.floor(random() * pool.length), 1)
    clips.push(entry.id)
  }
  return clips
}

function snapshot(room, me) {
  const { clips, hostSeen, ...view } = room
  view.takes = {}
  for (const [id, { score, details, seconds, missed }] of Object.entries(room.takes)) {
    // Completion is public inside the room. Scores are revealed one turn at a time.
    view.takes[id] =
      room.phase === 'review' && room.players[room.turn].id === id
        ? { score, details, seconds, missed }
        : { done: true }
  }
  return reply({ room: view, me, now: Date.now() })
}

function validateWave(buffer, meta) {
  const n = buffer.byteLength
  const v = new DataView(buffer)
  const four = (i) => v.getUint32(i)
  const u32 = (i) => v.getUint32(i, true)
  const u16 = (i) => v.getUint16(i, true)
  requireValue(
    n > 44 &&
      n <= 704044 &&
      n % 2 === 0 &&
      four(0) === 0x52494646 &&
      u32(4) === n - 8 &&
      four(8) === 0x57415645 &&
      four(12) === 0x666d7420 &&
      u32(16) === 16 &&
      u16(20) === 1 &&
      u16(22) === 1 &&
      u32(24) === 16000 &&
      u32(28) === 32000 &&
      u16(32) === 2 &&
      u16(34) === 16 &&
      four(36) === 0x64617461 &&
      u32(40) === n - 44,
    '녹음 형식을 확인해 주세요.',
  )
  requireValue(numeric(meta.score, 100), '점수를 확인할 수 없어요.')
  const result = { score: meta.score, seconds: (n - 44) / 32000, stage: meta.stage }
  if (meta.details) {
    const { match, rhythm, pace } = meta.details
    requireValue(
      [match, rhythm, pace].every((n) => numeric(n, 100)),
      '채점 항목을 확인해 주세요.',
    )
    result.details = { match, rhythm, pace }
  }
  if (!new Uint8Array(buffer, 44).some(Boolean)) {
    result.score = 0
    delete result.details
  }
  return result
}

async function readBody(req, max) {
  const reader = req.body?.getReader()
  requireValue(
    reader && Number(req.headers.get('content-length')) <= max,
    '전송할 데이터의 크기를 확인해 주세요.',
    413,
  )
  let length = 0
  const chunks = []
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > max) {
      await reader.cancel()
      throw new Problem(413, '녹음 파일이 너무 커요.')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes.buffer
}

// Closed and expired rooms cannot be read. Sweep abandoned objects in small
// batches on new games, including orphaned uploads from interrupted requests.
async function sweep(bucket, now) {
  for (const prefix of ['expire/', 'voice/']) {
    const { objects } = await bucket.list({ prefix, limit: 24 })
    const expired = objects.filter((o) => Number(o.key.split('/')[1]) <= now)
    if (!expired.length) continue
    if (prefix === 'expire/') {
      for (const { key } of expired) {
        const roomKey = roomPath(key.split('/')[2])
        const obj = await bucket.get(roomKey)
        if (obj && (await obj.json()).expires <= now) await bucket.delete(roomKey)
      }
    }
    await bucket.delete(expired.map((x) => x.key))
  }
}

async function create(bucket, ctx, id, p) {
  requireValue(
    numeric(p.genre, 3) && numeric(p.rounds, 5) && p.rounds > 0,
    '장르와 스테이지 수를 확인해 주세요.',
  )
  const now = Date.now()
  const person = profile(id, p)
  for (let i = 0; i < 5; i++) {
    const code = codeOf()
    const room = { ...newRoom(code, person, p, now), rev: 1, game: 0, expires: now + ttl, hostSeen: now }
    const stored = await bucket.put(roomPath(code), JSON.stringify(room), {
      onlyIf: { etagDoesNotMatch: '*' },
    })
    if (!stored) continue
    ctx.waitUntil(Promise.all([bucket.put('expire/' + room.expires + '/' + code, '1'), sweep(bucket, now)]))
    return snapshot(room, id)
  }
  throw new Problem(503, '방을 만들지 못했어요. 잠시 후에 다시 시도해 주세요.')
}

function apply(room, id, action, p, now) {
  try {
    return update(room, id, action, p, now)
  } catch (e) {
    throw new Problem(409, e.message)
  }
}

async function act(req, bucket, ctx, action) {
  const id = await memberId(req)
  const binary = action === 'take'
  const body = await readBody(req, binary ? 704044 : 2048)
  let p
  try {
    p = JSON.parse(binary ? req.headers.get('X-Stage-Info') : new TextDecoder().decode(body))
  } catch {
    throw new Problem(400, '잘못된 요청이에요.')
  }
  requireValue(p && typeof p === 'object' && !Array.isArray(p), '입력값을 확인해 주세요.')
  if (action === 'create') return create(bucket, ctx, id, p)
  requireValue(typeof p.code === 'string' && /^[A-Z0-9]{6}$/.test(p.code), '초대 코드 6자리를 확인해 주세요.')
  const key = roomPath(p.code)
  const wave = binary ? validateWave(body, p) : null
  let uploaded
  try {
    for (let retry = 0; retry < 10; retry++) {
      const stored = await bucket.get(key)
      const room = stored && (await stored.json())
      const now = Date.now()
      requireValue(
        room && room.expires > now && room.phase !== 'closed',
        '존재하지 않거나 종료된 방이에요.',
        404,
      )
      const member = room.players.some((person) => person.id === id)
      if (action !== 'join') requireValue(member, '방에서 나왔어요. 코드를 확인해 주세요.', 403)
      if (action === 'join' && member) return snapshot(room, id)
      if (!['join', 'leave', 'state'].includes(action))
        requireValue(p.game === room.game, '게임이 변경됐어요. 잠시 후 다시 시도해 주세요.', 409)

      const before = recordings(room)
      let changed = apply(room, id, 'tick', {}, now)
      if (action === 'audio') {
        const take = room.takes[p.playerId]
        requireValue(
          room.phase === 'review' &&
            p.stage === room.stage &&
            room.players[room.turn].id === p.playerId &&
            take?.file,
          '현재 순서의 녹음만 들을 수 있어요.',
          403,
        )
        const audio = await bucket.get(take.file)
        requireValue(audio, '녹음을 찾을 수 없어요.', 410)
        return new Response(audio.body, { headers: { ...common, 'Content-Type': 'audio/wav' } })
      }

      // The host changes automatically if their tab disappears. On an explicit
      // leave, the state machine promotes the next player immediately.
      if (action === 'state' && room.host !== id && now - room.hostSeen > 60000) {
        room.host = id
        room.hostSeen = now
        changed = true
      } else if (room.host === id && now - room.hostSeen > 15000) {
        room.hostSeen = now
        changed = true
      }
      if (action === 'take' && p.stage === room.stage && room.takes[id] && !room.takes[id].missed)
        return snapshot(room, id)
      if (action === 'unready') {
        requireValue(
          room.phase === 'practice' && p.stage === room.stage,
          '이미 카운트다운이 시작됐어요.',
          409,
        )
        room.ready = room.ready.filter((v) => v !== id)
        changed = true
      } else if (action !== 'state') {
        let payload = p
        if (action === 'join') payload = profile(id, p)
        if (action === 'start') payload = { clips: selectClips(room) }
        if (action === 'take') {
          payload = { ...wave, file: uploaded || 'voice/' + room.expires + '/' + crypto.randomUUID() }
        }
        const oldHost = room.host
        const applied = apply(room, id, action, payload, now)
        if (action === 'start') room.game++
        if (oldHost !== room.host) room.hostSeen = now
        if (binary && !uploaded) {
          await bucket.put(payload.file, body)
          uploaded = payload.file
        }
        changed = applied || changed
      }
      if (!changed) return snapshot(room, id)
      room.rev++
      // R2 evaluates the ETag in the same write. Concurrent joins, recordings
      // and countdown polls must never replace one another's changes.
      const saved = await bucket.put(key, JSON.stringify(room), { onlyIf: { etagMatches: stored.etag } })
      if (!saved) {
        await new Promise((resolve) => setTimeout(resolve, 25 + random() * 75))
        continue
      }
      uploaded = null
      const deleted = before.filter((file) => !recordings(room).includes(file))
      if (deleted.length) ctx.waitUntil(bucket.delete(deleted))
      if (room.phase === 'closed') ctx.waitUntil(bucket.delete(key))
      return action === 'leave' ? reply({ left: true }) : snapshot(room, id)
    }
    throw new Problem(503, '방 정보를 동기화하고 있어요. 다시 시도해 주세요.')
  } finally {
    if (uploaded) ctx.waitUntil(bucket.delete(uploaded))
  }
}

const actions = new Set([
  'create',
  'join',
  'state',
  'start',
  'ready',
  'unready',
  'take',
  'audio',
  'next',
  'again',
  'leave',
  'remove',
])
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/room/')) {
      if (['/', '/index.html'].includes(url.pathname) && typeof __STAGE_HTML__ !== 'undefined')
        return new Response(__STAGE_HTML__, {
          headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-cache' },
        })
      if (env.ASSETS) return env.ASSETS.fetch(req)
      return new Response('Not found', { status: 404 })
    }
    const action = url.pathname.slice('/api/room/'.length)
    if (!actions.has(action) || req.method !== 'POST') return reply({ error: '잘못된 요청이에요.' }, 405)
    if (!env.BUCKET) return reply({ error: '이 서버에서 온라인 방을 열 수 없어요.' }, 503)
    try {
      return await act(req, env.BUCKET, ctx, action)
    } catch (error) {
      if (error instanceof Problem) return reply({ error: error.message }, error.status)
      console.error('Room request failed', action, error.name, error.message)
      return reply({ error: '방 연결이 지연됐어요. 다시 시도해 주세요.' }, 503)
    }
  },
}
