import { $, btn, dialogue, esc, icon, mascot, page, round } from './ui.js'
import { available } from './clips.js'
import { showEntrance, readEntrance, showLobby } from './party-lobby.js'
import { showReview, showRanking, stopReview } from './party-review.js'
import { armMic, unlockPlayback, releasePlayback } from './party-mic.js'
import { prepareComparison, compareTake, releaseModel } from './compare.js'
import { stopVideo, showVideo, playVideo, pauseForMic, endDub } from './video.js'
import { curtain, setMusic } from './effects.js'
import './party.css'

let session
const site = 'https://slime-stage-show.hp27654.chatgpt.site/'
const keyName = (code) => 'slime-party.' + code
function remember(code, value) {
  try {
    if (value) sessionStorage.setItem(keyName(code), value)
    else sessionStorage.removeItem(keyName(code))
  } catch {} // A private tab can play without persistence.
}
function restore(code) {
  try {
    return sessionStorage.getItem(keyName(code))
  } catch {
    return null
  }
}
const key = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, '0')).join('')
function notice(text) {
  const node = $('[data-room-error]')
  if (node) node.textContent = text
}
const exitButton = () => round('room-exit', 'X', '방 나가기')

async function request(s, action, params = {}, audio) {
  const payload = { code: s.code, game: s.room?.game, stage: s.room?.stage, ...params }
  const headers = { 'X-Player-Key': s.key, 'Content-Type': audio ? 'audio/wav' : 'application/json' }
  if (audio) headers['X-Stage-Info'] = JSON.stringify(payload)
  const ctrl = new AbortController()
  const timeout = setTimeout(() => ctrl.abort(), audio ? 17000 : 10000)
  const sent = Date.now()
  try {
    const res = await fetch('/api/room/' + action, {
      method: 'POST',
      headers,
      cache: 'no-store',
      body: audio || JSON.stringify(payload),
      signal: ctrl.signal,
      keepalive: action === 'leave',
    })
    if (res.ok && action === 'audio') return await res.blob()
    if (!res.headers.get('Content-Type')?.includes('application/json')) throw Error()
    const data = await res.json()
    if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status })
    if (data.room && session === s) {
      const received = Date.now()
      // Use the fastest recent response to estimate network delay. Don't let
      // speech uploads or contended room writes pull the countdown off time.
      if (action !== 'take' && (received - sent < s.rtt || received - s.calibrated > 30000)) {
        s.rtt = received - sent
        s.calibrated = received
        s.offset = data.now - received + Math.min(300, s.rtt / 2)
      }
    }
    return data
  } catch (e) {
    if (e.status) throw e
    throw new Error('서버와 연결되지 않았어요. 네트워크를 확인하고 다시 시도해 주세요.')
  } finally {
    clearTimeout(timeout)
  }
}
function clean(s) {
  clearInterval(s.clock)
  clearTimeout(s.retry)
  s.generation++
  s.mic?.cancel()
  s.mic = null
  s.state = 'idle'
  s.saved = null
  s.pending = false
  stopReview()
  stopVideo()
  releaseModel()
}
function leave(s, error) {
  if (session !== s) return
  session = null
  clearTimeout(s.poll)
  clean(s)
  releasePlayback().catch(() => {})
  if (s.room) {
    remember(s.code, null)
    if (!error) request(s, 'leave').catch(() => {})
  }
  history.replaceState(null, '', location.pathname)
  if (error) {
    openParty(s.home)
    notice(error)
  } else s.home()
}

function schedule(s) {
  if (session !== s || !s.room) return
  clearTimeout(s.poll)
  const ms = s.losses
    ? Math.min(4300, 900 * s.losses)
    : s.room.phase === 'lobby'
      ? 1250
      : s.room.phase === 'results'
        ? 1800
        : 720
  s.poll = setTimeout(async () => {
    if (session !== s) return
    try {
      const data = await request(s, 'state')
      if (session !== s) return
      if (s.losses) notice('')
      s.losses = 0
      accept(s, data)
    } catch (e) {
      if (session !== s) return
      if ([401, 403, 404].includes(e.status)) return leave(s, e.message)
      if (++s.losses >= 2) notice('방에 다시 연결하고 있어요…')
    }
    schedule(s)
  }, ms)
}

function accept(s, { room, me }) {
  if (session !== s || (s.room && room.rev <= s.room.rev)) return
  const old = s.room
  s.room = room
  s.me = me
  s.code = room.code
  if (!old) {
    remember(s.code, s.key)
    history.replaceState(null, '', location.pathname + '#room=' + s.code)
    schedule(s)
  }
  if (old?.phase === 'review' && ['results', 'practice'].includes(room.phase)) {
    s.closing = true
    stopReview()
    curtain(() => {
      if (session !== s) return
      s.closing = false
      render(s)
    }).catch(() => {
      if (session === s && s.closing) {
        s.closing = false
        render(s)
      }
    })
    return
  }
  if (!s.closing) render(s)
}

function render(s) {
  const r = s.room
  const isStage = ['practice', 'countdown', 'recording'].includes(r.phase)
  const id = isStage
    ? 'stage-' + r.game + '-' + r.stage
    : r.phase === 'lobby'
      ? 'lobby'
      : r.phase + '-' + [r.stage, r.turn, r.host, ...r.players.map((p) => p.id)].join('-')
  if (s.screen !== id) {
    clean(s)
    s.screen = id
    if (isStage) buildStage(s)
    else if (r.phase === 'review') showReview(r, s.me, (playerId) => request(s, 'audio', { playerId }))
    else if (r.phase === 'results') showRanking(r, s.me)
  }
  if (r.phase === 'lobby') showLobby(r, s.me, location.origin + location.pathname + '#room=' + s.code)
  if (isStage) refreshStage(s)
}

function buildStage(s) {
  const r = s.room
  const c = (s.clip = available(0).find((c) => c.id === r.clipId))
  if (!c) {
    page('<section class="panel">새 버전으로 바뀌었어요. 새로고침해 주세요.</section>', exitButton())
    return
  }
  const source = c.excerpt
    ? `<a href="${esc(c.video)}" target="_blank" rel="noreferrer noopener">${esc(c.excerpt.channel)} ${icon('ExternalLink')}</a>`
    : '원음 더빙'
  page(
    `<section class="panel watch party-stage">
    <div class="scene-heading"><div class="badge">${icon('Star')} 무대 ${r.stage + 1}/${r.rounds}</div><h2>${esc(c.title)}</h2></div>
    <div class="screen">
      <div class="video">${c.original ? '<video preload="auto" playsinline disablepictureinpicture disableremoteplayback></video>' : ''}</div>
      <div class="credits"><span>${source}</span><span>방 ${esc(s.code)}</span></div>
      <small class="video-note" role="status"></small>
    </div>
    <div class="dub">
      ${dialogue(c)}
      <ol class="party-progress"></ol>
      <div class="controls" aria-live="polite"></div>
      <p class="party-error" data-room-error role="alert"></p>
    </div>
  </section>`,
    exitButton(),
  )
  showVideo(c)
  prepareComparison(c)
  s.clock = setInterval(() => clock(s), 70)
}

const time = (s) => Date.now() + s.offset
const active = (s, gen) => session === s && gen === s.generation
function controls(s, label, html) {
  if (s.controlsKey === label && $('.controls')?.hasChildNodes()) return
  s.controlsKey = label
  $('.controls').innerHTML = html
}
function refreshStage(s) {
  const r = s.room
  if (!s.clip || !$('.party-stage')) return
  const waiting = r.phase === 'practice'
  const count = Object.keys(r.takes).length
  const submitted = r.takes[s.me]
  const ready = r.ready.includes(s.me)
  const readyIDs = new Set(r.ready)
  $('.party-progress').innerHTML = r.players
    .map((p) => {
      const done = Boolean(r.takes[p.id])
      const label = done
        ? '제출 완료'
        : waiting
          ? readyIDs.has(p.id)
            ? '준비 완료'
            : '준비 중'
          : r.phase === 'countdown'
            ? '곧 시작'
            : '녹음 중'
      const remove = waiting && r.host === s.me && p.id !== s.me && !readyIDs.has(p.id)
      return `<li class="${readyIDs.has(p.id) ? 'armed' : ''} ${done ? 'sent' : ''}">
      ${mascot(p)}<span><bdi>${esc(p.name)}</bdi>${p.id === s.me ? ' (나)' : ''}</span>
      <small>${label}</small>
      ${remove ? btn('room-remove', '×', 'party-kick', `data-id="${p.id}" aria-label="${esc(p.name)} 내보내기"`) : ''}
    </li>`
    })
    .join('')
  if (submitted) {
    if (s.state !== 'submitted') {
      s.state = 'submitted'
      s.saved = null
      s.mic?.cancel()
      s.mic = null
      endDub()
    }
    controls(
      s,
      'sent' + count,
      `<div class="party-status">${icon('Check')} 녹음 제출 완료 · ${count}/${r.players.length}</div><small>모두 제출하면 입장 순서대로 공연을 시작해요.</small>`,
    )
  } else if (waiting) {
    if (ready && s.mic)
      controls(
        s,
        'armed',
        `<div class="party-status">${icon('Mic')} 준비 완료 · <span data-ready-count></span></div>
      <small>전원이 준비되면 동시에 녹음을 시작해요.</small>${btn('room-unready', '준비 취소', 'link')}`,
      )
    else if (!s.pending)
      controls(
        s,
        'practice',
        `<div class="actions">${btn('playVideo', icon('Play') + '재생', 'secondary')}${btn('room-ready', icon('Mic') + '녹음 준비', 'primary red')}</div>
      <small class="hint">${s.clip.ja ? '한글 발음을 보고 일본어로 따라 해요. ' : ''}전원이 준비되면 함께 녹음해요.<br>녹음은 이 방에서만 공유하고 무대가 끝나면 삭제해요.</small>`,
      )
    const readyCounter = $('[data-ready-count]')
    if (readyCounter) readyCounter.textContent = r.ready.length + '/' + r.players.length
  } else if (!['recording', 'processing', 'error', 'submitted'].includes(s.state)) {
    if (!s.mic) {
      if (!s.pending)
        controls(
          s,
          'rejoin',
          `<p>마이크를 다시 연결해 주세요.</p>${btn('room-ready', icon('Mic') + '녹음 참여')}`,
        )
      return
    }
    if (s.state !== 'countdown') {
      s.state = 'countdown'
      pauseForMic()
      controls(
        s,
        'countdown',
        '<div class="party-status">동시 녹음까지 <strong data-tick></strong></div><small>영상을 보며 대사를 따라 해요.</small>',
      )
    }
    clock(s)
  }
}

function clock(s) {
  if (session !== s || !s.room?.startAt) return
  if (s.state === 'countdown') {
    const left = s.room.startAt - time(s)
    if (left <= 0) return record(s)
    const node = $('[data-tick]')
    if (node) node.textContent = Math.ceil(left / 1000) + '초'
  } else if (s.state === 'recording') {
    const node = $('.countdown')
    if (node)
      node.textContent = '동시 녹음 중 · ' + Math.max(0, Math.ceil((s.stopAt - time(s)) / 1000)) + '초 남음'
  }
}

function record(s) {
  const gen = s.generation
  const c = s.clip
  const length = c.excerpt ? c.excerpt.end - c.excerpt.start : c.duration
  const seconds = Math.min(22, Math.max(8, length + 4), (s.room.deadline - time(s)) / 1000 - 2)
  if (seconds < 1 || !s.mic) {
    s.state = 'error'
    s.mic?.cancel()
    controls(s, 'late', '<small>녹음 시간이 지났어요. 잠시 후 평가를 시작해요.</small>')
    return
  }
  s.state = 'recording'
  s.stopAt = time(s) + seconds * 1000
  controls(
    s,
    'recording',
    `<div class="meter"><i></i></div>
    ${btn('room-stop', icon('Square') + '녹음 종료', 'primary red')}<p class="countdown"></p>`,
  )
  const box = $('.controls')
  s.mic.start({
    seconds,
    onLevel: (level) => box.style.setProperty('--level', level),
    onEnd: (result) => {
      if (!active(s, gen)) return
      s.mic = null
      endDub()
      finish(s, gen, result)
    },
  })
  playVideo(true)
}
async function finish(s, gen, result) {
  s.state = 'processing'
  const progress = (text) => {
    if (active(s, gen))
      controls(
        s,
        'processing' + text,
        `<p class="checking">${esc(text)}</p><small>모두 제출하면 자동으로 평가를 시작해요.</small>`,
      )
  }
  if (result.error) {
    s.state = 'error'
    controls(
      s,
      'micError',
      `<p class="party-error">${esc(result.error)}</p>${btn('room-ready', '마이크 다시 연결')}`,
    )
    return
  }
  progress('내 기기에서 녹음을 확인하고 있어요…')
  try {
    await compareTake(result, s.clip, () => active(s, gen), progress)
  } catch {
    if (active(s, gen)) notice('채점이 완료되지 않아 녹음만 공유해요.')
  }
  if (!active(s, gen)) return
  s.saved = result
  submit(s, gen, 0)
}

async function submit(s, gen, retries) {
  if (!active(s, gen) || !s.saved) return
  const { blob, score, details } = s.saved
  controls(
    s,
    'upload',
    '<p class="checking">녹음 전송 중…</p><small>이 방의 참가자만 들을 수 있어요.</small>',
  )
  try {
    const data = await request(s, 'take', { score: score ?? 0, details }, blob)
    if (active(s, gen)) accept(s, data)
  } catch (e) {
    if (!active(s, gen) || !s.saved) return
    if (retries < 2 && time(s) < s.room.deadline - 2000)
      s.retry = setTimeout(() => submit(s, gen, retries + 1), 650 * (retries + 1))
    else controls(s, 'upload-error', `<small>${esc(e.message)}</small>${btn('room-retry', '다시 전송')}`)
  }
}

async function ready(s) {
  const gen = s.generation
  if (s.mic || s.pending) return
  s.pending = true
  pauseForMic()
  controls(s, 'arming', '<p class="checking">마이크를 준비하고 있어요…</p>')
  try {
    const unlocked = unlockPlayback().catch(() => null)
    const mic = await armMic()
    if (!active(s, gen)) {
      mic.cancel()
      return
    }
    s.mic = mic
    s.state = 'idle'
    await unlocked
    if (!active(s, gen)) return
    if (s.room.phase === 'practice') {
      const data = await request(s, 'ready')
      if (active(s, gen)) accept(s, data)
    }
  } catch (error) {
    if (!active(s, gen)) return
    if (s.state !== 'recording' && s.state !== 'countdown') {
      s.mic?.cancel()
      s.mic = null
      notice(error.message)
    }
  } finally {
    if (active(s, gen)) {
      s.pending = false
      refreshStage(s)
    }
  }
}

export function openParty(home, code = '') {
  if (location.hostname.endsWith('.github.io')) {
    location.assign(site + (code ? '#room=' + code : '#online'))
    return
  }
  if (session) return
  setMusic(false)
  const existing = code && restore(code)
  const s = (session = {
    home,
    code,
    key: existing || key(),
    offset: 0,
    rtt: Infinity,
    calibrated: 0,
    generation: 0,
    losses: 0,
    state: 'idle',
    room: null,
  })
  showEntrance(code)
  if (existing) {
    s.busy = true
    notice('이전 방에 다시 연결하고 있어요…')
    request(s, 'state')
      .then((data) => {
        if (session === s) accept(s, data)
      })
      .catch((error) => {
        if (session !== s) return
        if (error.status === 404 || error.status === 403) remember(code, null)
        notice(error.message)
      })
      .finally(() => {
        s.busy = false
      })
  }
}
export function routeParty(home) {
  const match = /^#room=([a-zA-Z0-9]{6})$/i.exec(location.hash)
  if (match || location.hash === '#online') openParty(home, match?.[1]?.toUpperCase())
}

export async function partyButton(button) {
  const s = session
  if (!s) return
  const act = button.dataset.act.slice(5)
  if (act === 'exit') return leave(s)
  if (act === 'stop') {
    if (s.state === 'recording') {
      s.state = 'processing'
      s.mic.stop()
      endDub()
      controls(s, 'stopping', '<p class="checking">녹음을 마치고 있어요…</p>')
    }
    return
  }
  if (s.busy) return
  notice('')
  if (act === 'ready') return ready(s)
  if (act === 'retry') return submit(s, s.generation, 0)
  s.busy = true
  button.disabled = true
  try {
    let args = {}
    if (act === 'create' || act === 'join') {
      args = readEntrance()
      if (act === 'join' && args.code.length !== 6) throw Error('초대 코드 6자리를 확인해 주세요.')
    } else if (act === 'next') {
      args = { turn: s.room.turn, playerId: s.room.players[s.room.turn].id }
    } else if (act === 'remove') {
      const p = s.room.players.find((p) => p.id === button.dataset.id)
      if (!p || !confirm(p.name + ' 님을 방에서 내보낼까요?')) return
      args = { target: p.id }
    }
    const data = await request(s, act, args)
    if (session !== s) {
      if (['create', 'join'].includes(act) && data.room)
        request(s, 'leave', { code: data.room.code }).catch(() => {})
      return
    }
    if (act === 'unready') {
      s.mic?.cancel()
      s.mic = null
    }
    accept(s, data)
  } catch (e) {
    if (session === s) notice(e.message)
  } finally {
    s.busy = false
    if (button.isConnected) button.disabled = false
  }
}

// Keep the per-tab participant key for refresh, but never keep recording after leaving the page.
window.addEventListener('pagehide', () => {
  if (!session) return
  clearTimeout(session.poll)
  clean(session)
  session = null
  releasePlayback().catch(() => {})
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted && location.hash.startsWith('#room=')) location.reload()
})
