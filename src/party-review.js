import { $, btn, esc, icon, mascot, mic, page, round } from './ui.js'
import { celebrate, clearEffects, sound } from './effects.js'
import { playTake, stopPlayback, unlockPlayback } from './party-mic.js'
import './party-review.css'

const errorLine = '<p class="review-notice" role="alert" data-room-error></p>'
const cheers = ['토마토 세례!', '조금 더 힘내요!', '박수를 보내요!', '빛나는 연기!', '꽃길의 주인공!']
const action = (key, label, style = 'secondary') =>
  `<button type="button" class="${style}" data-review="${key}">${label}</button>`

let attempt = 0
let timer

export function stopReview() {
  // A slow download or an old onended must not reveal a previous player's score.
  attempt++
  clearTimeout(timer)
  stopPlayback()
  clearEffects()
}

function describe(caption, take) {
  if (take.missed) {
    caption.textContent = '시간 안에 녹음을 받지 못했어요.'
    return
  }
  const { match, rhythm, pace } = take.details || {}
  if (![match, rhythm, pace].every(Number.isFinite)) {
    caption.textContent = take.score
      ? '녹음한 목소리를 원래 대사와 비교했어요.'
      : '목소리를 구분하기 어려웠어요.'
    return
  }
  const metrics = [
    ['발음 유사도', match, '한 음절씩 또박또박 말해 봐요.'],
    ['리듬', rhythm, '대사 중간에 쉬는 곳을 맞춰 봐요.'],
    ['속도', pace, '대사를 시작하고 끝내는 시간을 맞춰 봐요.'],
  ]
  const weakest = metrics.reduce((a, b) => (a[1] <= b[1] ? a : b))
  caption.classList.add('breakdown')
  caption.innerHTML = `<div class="metrics">${metrics
    .map(([label, value]) => `<span style="--value:${value}%">${label} <b>${value}점</b></span>`)
    .join('')}</div>
    <p>${weakest[1] >= 85 ? '발음과 리듬, 속도까지 꼭 닮았어요!' : weakest[2]}</p>`
}

export function showReview(room, me, getAudio) {
  stopReview()
  const speaker = room.players[room.turn]
  const take = room.takes[speaker.id]
  const host = room.host === me
  const next =
    room.turn + 1 < room.players.length
      ? '다음 공연'
      : room.stage + 1 < room.rounds
        ? '다음 무대'
        : '결과 보기'

  page(
    `<section class="performance party-review">
    <div class="performer">
      <div class="badge">${icon('Star')} 무대 ${room.stage + 1}/${room.rounds} · 평가 ${room.turn + 1}/${room.players.length}</div>
      <h2><bdi>${esc(speaker.name)}</bdi></h2>
    </div>
    <div class="solo entrance">${mascot(speaker)}${mic}</div>
    <div class="caption" aria-live="polite"></div>
    <div class="verdict" aria-live="polite"></div>
    ${errorLine}
  </section>`,
    round('room-exit', 'Home', '방 나가기'),
  )

  const stage = $('.party-review')
  const caption = stage.querySelector('.caption')
  const verdict = stage.querySelector('.verdict')
  const actor = stage.querySelector('.solo')
  let audio

  function reveal() {
    stopReview()
    actor.classList.remove('sing')
    describe(caption, take)
    const score = take.score
    const replay = take.missed ? '' : action('replay', icon('RotateCcw') + '다시 듣기')
    const proceed = host ? btn('room-next', next, 'primary', 'disabled') : ''
    verdict.innerHTML = `
      <div class="points"><strong class="score">${score}점</strong> ${take.missed ? '녹음 미제출' : cheers[Math.min(4, Math.floor(score / 20))]}</div>
      ${replay || proceed ? `<div class="actions">${replay}${proceed}</div>` : ''}
      ${host ? '' : '<p class="review-wait">방장이 다음 순서로 넘길 때까지 기다려 주세요.</p>'}`
    if (host) {
      const button = verdict.querySelector('[data-act="room-next"]')
      timer = setTimeout(() => {
        button.disabled = false
      }, 1500)
    }
    if (!take.missed) celebrate(score)
  }

  function unavailable() {
    stopReview()
    actor.classList.remove('sing')
    caption.textContent = '재생할 수 없어요. 다시 듣거나 점수만 확인해 주세요.'
    verdict.innerHTML = `<div class="actions">${action('retry', icon('Play') + '다시 듣기')}${action('skip', '점수 보기', 'primary')}</div>`
  }

  async function listen() {
    stopReview()
    const token = attempt
    const current = () => token === attempt && stage.isConnected
    caption.classList.remove('breakdown')
    caption.textContent = '목소리를 불러오고 있어요…'
    verdict.innerHTML = action('skip', '재생 건너뛰기', 'review-skip')
    try {
      if (!audio) {
        timer = setTimeout(unavailable, 12000)
        const blob = await getAudio(speaker.id)
        if (!current()) return
        clearTimeout(timer)
        audio = blob
      }
      actor.classList.add('sing')
      caption.textContent = '녹음 재생 중…'
      await playTake(audio)
      if (current()) reveal()
    } catch {
      if (current()) {
        audio = null
        unavailable()
      }
    }
  }
  verdict.onclick = (event) => {
    const button = event.target.closest('[data-review]')
    if (!button || !stage.isConnected) return
    if (button.dataset.review === 'skip') return reveal()
    // Restore audio during a user gesture even if a retry has to download first.
    unlockPlayback().catch(() => {})
    listen()
  }
  if (take.missed) reveal()
  else listen()
}

export function showRanking(room, me) {
  stopReview()
  const host = room.host === me
  const order = room.players
    .map((player) => ({ ...player, total: room.totals[player.id] }))
    .sort((a, b) => b.total - a.total)
  page(
    `<section id="results" class="panel party-ranking">
    <div class="trophy">${icon('Trophy')}</div>
    <h2>커튼콜</h2>
    <p>${room.rounds}개 무대의 최종 점수</p>
    <ol>${order
      .map((p) => {
        const rank = order.findIndex((other) => other.total === p.total) + 1
        return `<li${p.id === me ? ' aria-current="true"' : ''}>
        <b>${rank}위</b>${mascot(p)}
        <span><bdi>${esc(p.name)}</bdi>${p.id === me ? '<em>나</em>' : ''}</span>
        <strong>${p.total}점</strong>
      </li>`
      })
      .join('')}</ol>
    <div class="actions">${btn('room-exit', '방 나가기', 'secondary')}${host ? btn('room-again', '한 판 더') : ''}</div>
    ${host ? '' : '<p class="review-wait">방장이 한 판 더 시작하면 대기실로 돌아가요.</p>'}
    ${errorLine}
  </section>`,
    '',
  )
  sound('win')
}
