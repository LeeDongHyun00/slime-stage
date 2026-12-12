import test from 'node:test'
import assert from 'node:assert/strict'
import { newRoom, update } from '../worker/state.js'

const player = (id) => ({ id, name: id + ' 슬라임', animal: 1, color: 3 })
const take = (score, stage = 0) => ({ stage, score, seconds: 3, file: 'take-' + score + '.wav' })
const start = (room) =>
  update(
    room,
    room.host,
    'start',
    {
      clips: Array.from({ length: room.rounds }, (_, n) => 'anime-0' + (n + 1)),
    },
    300,
  )
const join = (room, id) => update(room, id, 'join', player(id), 200)
const ready = (room, id, now = 1000) => update(room, id, 'ready', { stage: room.stage }, now)
const next = (room) => update(room, room.host, 'next', { stage: room.stage, turn: room.turn }, 85000)

function lobby(count = 2, rounds = 1) {
  const room = newRoom('HELLO1', player('a'), { genre: 1, rounds }, 100)
  for (const id of ['b', 'c', 'd'].slice(0, count - 1)) join(room, id)
  return room
}

function countdown(count = 2, rounds = 1) {
  const room = lobby(count, rounds)
  start(room)
  for (const { id } of room.players) ready(room, id)
  return room
}

function rejected(room, ...args) {
  const before = structuredClone(room)
  assert.throws(() => update(room, ...args), /[가-힣]/)
  assert.deepEqual(room, before, 'bad commands must not modify even part of a room')
}

test('only the host starts a game, and only the lobby admits new players', () => {
  const room = lobby(1)
  assert.throws(() => start(room), /두 명/)
  rejected(room, 'x', 'join', player('y'), 200)
  rejected(room, '__proto__', 'join', player('__proto__'), 200)
  join(room, 'b')
  rejected(room, 'b', 'start', { clips: ['anime-01'] }, 300)
  rejected(room, 'a', 'start', { clips: [] }, 300)
  rejected(room, 'b', 'remove', { target: 'a' }, 300)
  rejected(room, 'a', 'remove', { target: 'a' }, 300)
  join(room, 'c')
  join(room, 'd')
  assert.throws(() => join(room, 'e'), /가득/)
  update(room, 'a', 'remove', { target: 'c' }, 250)
  start(room)
  assert.equal(room.phase, 'practice')
  assert.equal(room.clipId, 'anime-01')
  assert.deepEqual(
    room.players.map((p) => p.id),
    ['a', 'b', 'd'],
  )
  rejected(room, 'c', 'ready', { stage: 0 }, 500)
  rejected(room, 'e', 'join', player('e'), 500)
  rejected(room, 'a', 'again', {}, 500)
})

test('everyone gets a single future record window, even with delayed polls and duplicate clicks', () => {
  const room = lobby(3)
  start(room)
  ready(room, 'c', 900)
  assert.equal(ready(room, 'c'), false)
  ready(room, 'b')
  assert.equal(room.phase, 'practice')
  assert.equal(room.startAt, null)
  ready(room, 'a', 1200)
  assert.equal(room.phase, 'countdown')
  assert.equal(room.startAt, 5700)
  assert.equal(room.deadline, 50700)
  assert.equal(ready(room, 'a', 4200), false)
  assert.equal(update(room, 'a', 'tick', {}, 5699), false)
  rejected(room, 'a', 'take', take(80), 5699)
  rejected(room, 'a', 'remove', { target: 'c' }, 5700)
  assert.equal(update(room, 'b', 'tick', {}, 5700), true)
  assert.equal(room.phase, 'recording')
  assert.equal(update(room, 'b', 'tick', {}, 5701), false)
  assert.equal(room.startAt, 5700)
  rejected(room, 'c', 'take', take(101), 7000)
  rejected(room, 'c', 'take', { ...take(65), seconds: -1 }, 7000)
})

test('racing takes are committed once, then replay follows entry order across five stages', () => {
  let room = countdown(3, 5)
  for (let i = 0; i < 5; i++) {
    if (i) {
      assert.equal(room.phase, 'practice')
      assert.deepEqual(room.ready, [])
      assert.deepEqual(room.takes, {})
      rejected(room, 'a', 'ready', { stage: i - 1 }, 0)
      for (const p of room.players) ready(room, p.id, 100000 * i)
    }
    assert.equal(room.clipId, 'anime-0' + (i + 1))
    const t = room.startAt + 3000
    update(room, 'c', 'take', take(42, i), t)
    rejected(room, 'c', 'take', take(80, i), t)
    rejected(room, 'a', 'take', take(88, i - 1), t)
    update(room, 'b', 'take', take(90, i), t + 10)
    assert.equal(room.phase, 'recording')
    room = JSON.parse(JSON.stringify(room))
    update(room, 'a', 'take', take(55, i), t + 11)
    assert.equal(room.phase, 'review')
    assert.equal(room.turn, 0)
    rejected(room, 'a', 'take', take(75, i), t + 12)
    rejected(room, 'b', 'next', { stage: i, turn: 0 }, t + 13)
    for (const [turn, score] of [55, 90, 42].entries()) {
      assert.equal(room.turn, turn)
      assert.deepEqual(room.takes[room.players[turn].id], take(score, i))
      next(room)
      rejected(room, 'a', 'next', { stage: i, turn }, t + 15)
    }
    assert.deepEqual(room.totals, { a: 55 * (i + 1), b: 90 * (i + 1), c: 42 * (i + 1) })
  }
  assert.equal(room.phase, 'results')
  assert.deepEqual(room.takes, {})
  rejected(room, 'b', 'again', {}, 600000)
  update(room, 'a', 'again', {}, 600000)
  assert.equal(room.phase, 'lobby')
  assert.equal(room.stage, 0)
  assert.deepEqual(room.totals, { a: 0, b: 0, c: 0 })
  start(room)
  assert.equal(room.phase, 'practice')
})

test('deadline gives zeros only to missing players even if no one polled during capture', () => {
  const room = countdown(2)
  update(room, 'a', 'take', take(84), room.deadline - 1)
  rejected(room, 'b', 'take', take(60), room.deadline)
  assert.equal(update(room, 'b', 'tick', {}, room.deadline), true)
  assert.equal(room.phase, 'review')
  assert.deepEqual(room.takes.a, take(84))
  assert.deepEqual(room.takes.b, { score: 0, seconds: 0, missed: true })
  assert.equal(update(room, 'a', 'tick', {}, room.deadline + 1), false)
  next(room)
  next(room)
  assert.deepEqual(room.totals, { a: 84, b: 0 })
  const idle = countdown(4)
  update(idle, 'd', 'tick', {}, idle.deadline + 1)
  assert.equal(idle.phase, 'review')
  assert.ok(idle.players.every((p) => idle.takes[p.id].missed))
})

test('removal and host succession do not strand the countdown or recording', () => {
  const room = lobby(4)
  start(room)
  ready(room, 'b')
  ready(room, 'c')
  update(room, 'a', 'remove', { target: 'd' }, 1001)
  assert.equal(room.phase, 'practice')
  update(room, 'a', 'leave', {}, 1002)
  assert.equal(room.host, 'b')
  assert.equal(room.phase, 'countdown')
  update(room, 'c', 'take', take(65), room.startAt + 4000)
  assert.equal(room.phase, 'recording')
  update(room, 'b', 'leave', {}, 12000)
  assert.equal(room.host, 'c')
  assert.equal(room.phase, 'review')
  next(room)
  assert.deepEqual(room.totals, { c: 65 })
  update(room, 'c', 'leave', {}, 90000)
  assert.equal(room.phase, 'closed')
  assert.equal(room.host, null)
  assert.throws(() => join(room, 'd'), /종료/)
})

test('departures before, during and after a review preserve the remaining order', () => {
  const room = countdown(4)
  for (const p of room.players) update(room, p.id, 'take', take(31), 9000)
  next(room)
  update(room, 'a', 'leave', {}, 90000)
  assert.equal(room.players[room.turn].id, 'b')
  update(room, 'b', 'leave', {}, 90010)
  assert.equal(room.players[room.turn].id, 'c')
  rejected(room, 'c', 'next', { stage: 0, turn: 0, playerId: 'b' }, 90020)
  next(room)
  update(room, 'd', 'leave', {}, 90030)
  assert.equal(room.phase, 'results')
  assert.deepEqual(room.totals, { c: 31 })
})
