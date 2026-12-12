import { genres, pickStages } from './clips.js'
import { $, esc, btn, icon, round, page, mascot, mic, animals, animalNames, hues, colors } from './ui.js'
import { celebrate, clearEffects, curtain, sound } from './effects.js'
import { startTake } from './voice.js'
import { compareTake, cancelComparison, releaseModel } from './compare.js'
import { stopVideo, showVideo, playVideo } from './video.js'
import './game.css'

const players = [0, 1, 2, 0].map((animal, i) => ({ animal, color: i, name: '플레이어 ' + (i + 1) }))
let genre = 0,
  count = 1,
  rounds = 3,
  editing = 0
let stages,
  stage,
  turn,
  totals,
  takes = [],
  take
let capture,
  clock,
  replay,
  session = 0,
  transition = false
const current = () => stages[stage]
const name = (i) => esc(players[i].name.trim() || '플레이어 ' + (i + 1))
const option = (act, i, active, label, extra = '') =>
  btn(act, label, 'option', `data-i="${i}" aria-pressed="${i === active}" ${extra}`)
const numbers = (act, n, active, unit) =>
  Array.from({ length: n }, (_, i) => option(act, i + 1, active, i + 1 + unit)).join('')
const back = round('home', 'ArrowLeft', '뒤로')
const header = (title) => `<h2>${title}</h2>`
const badge = () => `<div class="badge">${icon('Star')} 스테이지 ${stage + 1} / ${rounds}</div>`
const line = () => `<div class="line"><div class="target" lang="ko">${esc(current().line)}</div></div>`

let firstClip
export function chooseFirst(clip) {
  firstClip = clip
  genre = clip.genre
  setup()
}
export function setup() {
  const p = players[editing]
  page(
    `<section class="panel setup">
    ${header('게임 준비')}
    <div class="genres options" role="group" aria-label="명대사 장르">${genres.map((g, i) => option('genre', i, genre, g)).join('')}</div>
    <div class="settings">
    ${firstClip ? btn('clearFirst', '첫 무대 · ' + esc(firstClip.title) + icon('X'), 'first-choice', 'aria-label="첫 무대 선택 해제"') : ''}
      <div><h3>${icon('Users')} 플레이어</h3><div class="options">${numbers('count', 4, count, '명')}</div></div>
      <div><h3>${icon('Clapperboard')} 스테이지</h3><div class="options">${numbers('rounds', 5, rounds, '')}</div></div>
    </div>
    <div class="avatars">${players
      .slice(0, count)
      .map((a, i) => option('edit', i, editing, mascot(a) + (i + 1) + 'P'))
      .join('')}</div>
    <div class="custom">
      <div class="preview">${mascot(p)}</div>
      <div class="form">
        <label>${icon('Pencil')}<input id="playerName" maxlength="10" aria-label="플레이어 이름" placeholder="플레이어 ${editing + 1}" value="${esc(p.name)}"></label>
        <div class="options">${animals.map((_, i) => option('animal', i, p.animal, animalNames[i])).join('')}</div>
        <div class="swatches">${hues.map((h, i) => option('color', i, p.color, i === p.color ? icon('Check') : '', `aria-label="${colors[i]}" style="--h:${h}"`)).join('')}</div>
      </div>
    </div>
    ${btn('begin', '무대로 가기' + icon('ChevronRight'))}
  </section>`,
    back,
  )
  const input = $('#playerName')
  input.oninput = () => {
    p.name = input.value
  }
  input.onfocus = () => input.select()
}

function begin() {
  dispose(false)
  totals = Array(count).fill(0)
  stages = pickStages(genre, rounds)
  if (firstClip) {
    stages = [firstClip, ...stages.filter((c) => c.id !== firstClip.id)].slice(0, rounds)
    firstClip = null
  }
  stage = 0
  sound('start')
  watch()
}

function watch() {
  const c = current()
  page(`<section class="panel watch">${badge()}${header(esc(c.title))}
    <div class="video"><video tabindex="-1" playsinline webkit-playsinline preload="auto" disablepictureinpicture disableremoteplayback aria-label="${esc(c.title)} 연습 영상"></video></div>
    <div class="credits"><span>${genres[c.genre]} · ${c.original ? '작품 영상' : '슬라임 연습 영상'}</span><span>${c.duration.toFixed(1)}초</span></div>
    ${line()}
    <div class="actions">${btn('playVideo', icon('Play') + '재생', 'secondary')}${btn('ready', icon('Mic') + '따라하기')}</div>
    <small class="hint" aria-live="polite"></small>
  </section>`)
  showVideo(c)
}

function recordScreen() {
  stopVideo()
  resetInput()
  page(
    `<section class="panel record">${badge()}
    ${header(name(turn) + ' 차례')}
    <div class="solo">${mascot(players[turn])}${mic}</div>
    ${line()}
    <div class="controls" aria-live="polite"></div>
  </section>`,
    round('quit', 'Home', '처음으로') + btn('watch', icon('MonitorPlay') + '다시 보기', 'glass help'),
  )
  choices()
}
function choices(message = '') {
  $('.controls').innerHTML = `
    ${message ? `<p class="error">${esc(message)}</p>` : ''}
    ${btn('record', icon('Mic') + '녹음 시작', 'primary red')}

    <small class="hint">녹음을 마치면 바로 채점해요. 녹음은 이번 무대까지만 보관해요.<br>브라우저 음성 인식에 음성이 전송될 수 있어요.<br>인식 실패 시 Whisper를 내려받아 기기에서 분석해요(첫 실행 약 100MB).</small>`
}

function resetInput() {
  session++
  clearInterval(clock)
  capture?.cancel()
  capture = null
  if (take?.url) URL.revokeObjectURL(take.url)
  take = null
  cancelComparison()
}
async function finishRecording(result) {
  clearInterval(clock)
  capture = null
  if (result.error) {
    choices(result.error)
    return
  }
  const token = session
  const active = () => token === session
  const progress = (message) => {
    if (active())
      $('.controls').innerHTML =
        `<p class="checking">${esc(message)}</p>${btn('retry', '다시 녹음', 'link')}`
  }
  take = result
  progress('대사와 리듬을 비교하고 있어요…')
  try {
    await compareTake(result, current(), active, progress)
    if (!active()) return
    if (result.score === null) throw new Error('unavailable')
  } catch {
    if (active()) {
      resetInput()
      choices('이 기기에서 음성을 분석하지 못했어요. 다시 녹음해 주세요.')
    }
    return
  }
  takes.push(result)
  take = null
  if (++turn < count) {
    sound('done')
    recordScreen()
  } else {
    turn = 0
    perform()
  }
}

async function record() {
  const token = ++session
  const c = current()
  const box = $('.controls')
  box.innerHTML = '<p>마이크를 준비하고 있어요…</p>' + btn('retry', '취소', 'link')
  try {
    const recorder = await startTake({
      lang: c.lang,
      target: c.line,
      duration: c.duration,
      onLevel: (level) => box.style.setProperty('--level', level),
      onEnd: (result) => {
        if (token === session) finishRecording(result)
        else if (result.url) URL.revokeObjectURL(result.url)
      },
    })
    if (token !== session) {
      recorder.cancel()
      return
    }
    capture = recorder
    const end = Date.now() + 1000 * Math.max(c.duration + 6, 10)
    box.innerHTML = `<div class="meter"><i></i></div>
      ${btn('stop', icon('Square') + '녹음 종료', 'primary red')}
      <p class="countdown"></p>`
    function tick() {
      const seconds = Math.ceil((end - Date.now()) / 1000)
      $('.countdown').textContent =
        seconds > 0 ? '녹음 중 · ' + seconds + '초 남음' : '대사를 확인하고 있어요…'
    }
    clock = setInterval(tick, 200)
    tick()
  } catch (error) {
    if (token === session) choices(error.message)
  }
}

function stopReplay() {
  if (replay) {
    replay.onended = replay.onerror = null
    replay.pause()
    replay = null
  }
  clearEffects()
}
function perform() {
  stopReplay()
  const item = takes[turn]
  page(`<section class="performance">${badge()}${header(name(turn))}
    <div class="solo entrance">${mascot(players[turn])}${mic}</div>
    <div class="caption">녹음 재생 중…</div>
    <div class="verdict" aria-live="polite"></div>
  </section>`)
  const actor = $('.solo')
  const reveal = () => {
    if (!actor.isConnected) return
    actor.classList.remove('sing')
    const score = item.score
    const band = Math.min(4, Math.floor(score / 20))
    const cheers = ['토마토 세례!', '조금 더 힘내요!', '박수를 보내요!', '빛나는 연기!', '꽃길의 주인공!']
    $('.caption').textContent = item.silent
      ? '소리가 없었어요'
      : item.transcript || '음향 비교로 채점했어요'
    $('.verdict').innerHTML = `
      <div class="points"><strong class="score">${score}점</strong> ${cheers[band]}</div>
      <div class="actions">
      ${btn('replay', icon('RotateCcw') + '다시 듣기', 'secondary')}
      ${btn('next', (turn + 1 < count ? '다음 공연' : stage + 1 < rounds ? '다음 무대' : '결과 보기') + icon('ChevronRight'))}
      </div>`
    celebrate(score)
  }
  replay = new Audio(item.url)
  replay.onended = reveal
  replay.onplaying = () => actor.classList.add('sing')
  replay.onerror = () => {
    if (!actor.isConnected) return
    reveal()
    $('.caption').textContent = '녹음을 재생할 수 없어요.'
  }
  replay.play().catch(() => {
    if (!actor.isConnected || $('.score')) return
    $('.caption').textContent = '버튼을 눌러 녹음을 들어 보세요.'
    $('.verdict').innerHTML = btn('replay', icon('Play') + '재생')
  })
}
async function next() {
  stopReplay()
  if (++turn < count) {
    perform()
    return
  }
  takes.forEach((t, i) => {
    totals[i] += t.score
  })
  dispose(false)
  stage++
  if (stage === rounds) releaseModel()
  transition = true
  $('#app').inert = true
  try {
    await curtain(stage < rounds ? watch : results)
  } finally {
    $('#app').inert = false
    transition = false
  }
}
function results() {
  const order = totals.map((score, i) => ({ score, i })).sort((a, b) => b.score - a.score)
  page(
    `<section id="results" class="panel">
    <div class="trophy">${icon('Trophy')}</div>
    ${header('커튼콜')}
    <p>${rounds}개 무대의 최종 점수</p>
    <ol>${order
      .map(
        ({ score, i }) => `<li>
       <b>${order.findIndex((p) => p.score === score) + 1}위</b>${mascot(players[i])}
       <span>${name(i)}</span><strong>${score}점</strong>
    </li>`,
      )
      .join('')}</ol>
    <div class="actions">${btn('home', '처음으로', 'secondary')}${btn('again', '한 판 더')}</div>
    </section>`,
    '',
  )
  sound('win')
}
export function dispose(unload = true) {
  if (unload) {
    releaseModel()
    firstClip = null
  }
  stopVideo()
  resetInput()
  stopReplay()
  takes.forEach((t) => {
    if (t.url) URL.revokeObjectURL(t.url)
  })
  takes = []
  turn = 0
}

export function handleGame(act, i) {
  if (transition) return
  switch (act) {
    case 'clearFirst':
      firstClip = null
      setup()
      break
    case 'genre':
      firstClip = null
      genre = i
      setup()
      break
    case 'count':
      count = i
      editing = Math.min(editing, i - 1)
      setup()
      break
    case 'rounds':
      rounds = i
      setup()
      break
    case 'edit':
      editing = i
      setup()
      break
    case 'animal':
      players[editing].animal = i
      setup()
      break
    case 'color':
      players[editing].color = i
      setup()
      break
    case 'begin':
      begin()
      break
    case 'watch':
      resetInput()
      watch()
      break
    case 'playVideo':
      playVideo()
      break
    case 'ready':
      recordScreen()
      break
    case 'record':
      record()
      break
    case 'stop':
      clearInterval(clock)
      $('.controls').innerHTML = '<p>대사를 확인하고 있어요…</p>'
      capture?.stop()
      break
    case 'retry':
      resetInput()
      choices()
      break
    case 'replay':
      perform()
      break
    case 'next':
      next()
      break
    case 'again':
      setup()
      break
  }
}
