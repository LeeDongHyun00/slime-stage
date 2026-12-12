// Deterministic transitions: the storage layer supplies server time and retries
// conflicting writes against the latest room. Keep file I/O outside this module.
const COUNTDOWN_MS = 4500
const SUBMISSION_MS = 45000

function requireThat(condition, message) {
  if (!condition) throw new Error(message)
}

function validId(id) {
  return typeof id === 'string' && id.length > 0 && !Object.hasOwn(Object.prototype, id)
}

export function newRoom(code, host, { genre, rounds }, now) {
  requireThat(validId(host?.id), '방장 정보를 확인해 주세요.')
  return {
    code,
    createdAt: now,
    host: host.id,
    players: [host],
    genre,
    rounds,
    phase: 'lobby',
    clips: [],
    stage: 0,
    clipId: null,
    ready: [],
    takes: {},
    startAt: null,
    deadline: null,
    turn: 0,
    totals: { [host.id]: 0 },
  }
}

function clearStage(room) {
  room.ready = []
  room.takes = {}
  room.startAt = null
  room.deadline = null
  room.turn = 0
}

function beginCountdown(room, now) {
  if (room.ready.length !== room.players.length) return
  room.phase = 'countdown'
  room.startAt = now + COUNTDOWN_MS
  room.deadline = room.startAt + SUBMISSION_MS
}

function beginReview(room) {
  room.phase = 'review'
  room.turn = 0
}

// Delayed polling can cross both boundaries in a single request.
function tick(room, now) {
  if (room.phase !== 'countdown' && room.phase !== 'recording') return false
  if (now >= room.deadline) {
    for (const { id } of room.players) {
      room.takes[id] ??= { score: 0, seconds: 0, missed: true }
    }
    beginReview(room)
    return true
  }
  if (room.phase === 'countdown' && now >= room.startAt) {
    room.phase = 'recording'
    return true
  }
  return false
}

function finishStage(room) {
  for (const { id } of room.players) room.totals[id] += room.takes[id].score
  clearStage(room)
  if (room.stage + 1 === room.rounds) {
    room.phase = 'results'
  } else {
    room.stage++
    room.clipId = room.clips[room.stage]
    room.phase = 'practice'
  }
}

function leave(room, id, now) {
  const index = room.players.findIndex((p) => p.id === id)
  requireThat(index !== -1, '이미 방을 나간 플레이어예요.')
  room.players.splice(index, 1)
  room.ready = room.ready.filter((p) => p !== id)
  delete room.takes[id]
  delete room.totals[id]
  if (room.host === id) room.host = room.players[0]?.id ?? null
  if (!room.players.length) {
    clearStage(room)
    room.phase = 'closed'
    room.clips = []
    room.clipId = null
  } else if (room.phase === 'practice') {
    beginCountdown(room, now)
  } else if (room.phase === 'countdown' || room.phase === 'recording') {
    if (Object.keys(room.takes).length === room.players.length) beginReview(room)
    else tick(room, now)
  } else if (room.phase === 'review') {
    // Keep the same speaker when an earlier participant leaves. If the
    // speaker leaves, the next one slides into their slot automatically.
    if (index < room.turn) room.turn--
    if (room.turn === room.players.length) finishStage(room)
  }
  return true
}

export function update(room, id, action, payload = {}, now) {
  if (action === 'tick') return tick(room, now)
  requireThat(room.phase !== 'closed', '이미 종료된 방이에요.')
  if (action === 'join') {
    requireThat(room.phase === 'lobby', '이미 게임을 시작했어요. 다음 판에 참가해 주세요.')
    requireThat(validId(id) && payload?.id === id, '참가자 정보를 확인해 주세요.')
    requireThat(!room.players.some((p) => p.id === id), '이미 참가한 방이에요.')
    requireThat(room.players.length < 4, '방이 가득 찼어요. 최대 4명까지 참가할 수 있어요.')
    room.players.push(payload)
    room.totals[id] = 0
    return true
  }
  requireThat(
    room.players.some((p) => p.id === id),
    '이 방에 참가한 플레이어만 이용할 수 있어요.',
  )
  if (['start', 'remove', 'next', 'again'].includes(action)) {
    requireThat(room.host === id, '방장만 할 수 있어요.')
  }
  if (['ready', 'take', 'next'].includes(action)) {
    requireThat(payload?.stage === room.stage, '무대가 바뀌었어요. 새 무대를 확인해 주세요.')
  }
  switch (action) {
    case 'leave':
      return leave(room, id, now)
    case 'remove':
      requireThat(['lobby', 'practice'].includes(room.phase), '대기실과 연습 중에만 내보낼 수 있어요.')
      requireThat(payload?.target !== id, '방장은 나가기 버튼을 이용해 주세요.')
      return leave(room, payload?.target, now)
    case 'start': {
      requireThat(room.phase === 'lobby', '이미 게임을 시작했어요.')
      requireThat(room.players.length >= 2, '두 명 이상 모이면 시작할 수 있어요.')
      const clips = payload?.clips
      requireThat(
        Array.isArray(clips) &&
          clips.length === room.rounds &&
          clips.every((clip) => typeof clip === 'string' && clip.length) &&
          new Set(clips).size === room.rounds,
        '무대에 필요한 장면을 준비하지 못했어요.',
      )
      room.clips = [...clips]
      room.clipId = clips[0]
      room.phase = 'practice'
      return true
    }
    case 'ready':
      if (room.ready.includes(id)) return false
      requireThat(room.phase === 'practice', '지금은 마이크를 준비할 수 없어요.')
      room.ready.push(id)
      beginCountdown(room, now)
      return true
    case 'take': {
      requireThat(
        (room.phase === 'countdown' || room.phase === 'recording') &&
          now >= room.startAt &&
          now < room.deadline,
        '지금은 녹음을 제출할 수 없어요.',
      )
      requireThat(!Object.hasOwn(room.takes, id), '이미 녹음을 제출했어요.')
      const { score, seconds } = payload
      requireThat(
        Number.isInteger(score) && score >= 0 && score <= 100 && Number.isFinite(seconds) && seconds >= 0,
        '녹음 결과를 확인해 주세요.',
      )
      room.phase = 'recording'
      room.takes[id] = payload
      if (room.players.every((p) => Object.hasOwn(room.takes, p.id))) beginReview(room)
      return true
    }
    case 'next':
      requireThat(
        room.phase === 'review' &&
          payload.turn === room.turn &&
          (payload.playerId === undefined || payload.playerId === room.players[room.turn].id),
        '이미 평가 순서가 바뀌었어요.',
      )
      if (++room.turn === room.players.length) finishStage(room)
      return true
    case 'again':
      requireThat(room.phase === 'results', '결과를 확인한 후에 다시 시작할 수 있어요.')
      room.phase = 'lobby'
      room.clips = []
      room.stage = 0
      room.clipId = null
      for (const { id } of room.players) room.totals[id] = 0
      return true
    default:
      throw new Error('알 수 없는 요청이에요.')
  }
}
