import { clips } from './clips.js'
import { $, esc, btn, icon, round, page, mascot, mic, animals, animalNames, hues, colors } from './ui.js'
import { celebrate, clearEffects, curtain, sound } from './effects.js'
import { startTake, scoreText } from './voice.js'
import { stopVideo, showVideo, speak } from './video.js'
import './game.css'

const players = [0, 1, 2, 0].map((animal, i) => ({ animal, color: i, name: '플레이어 ' + (i + 1) }))
let count = 1,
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
const line = () =>
  `<div class="line"><div class="target" lang="${current().lang}">${esc(current().line)}</div><small>${esc(current().translation)}</small></div>`

export function setup() {
  const p = players[editing]
  page(
    `<section class="panel setup">
    ${header('게임 준비')}
    <div class="settings">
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
  dispose()
  totals = Array(count).fill(0)
  stages = clips.slice()
  for (let i = stages.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[stages[i], stages[j]] = [stages[j], stages[i]]
  }
  stage = 0
  sound('start')
  watch()
}

function watch() {
  const c = current()
  page(`<section class="panel watch">${badge()}${header(c.title)}
    <div class="video"></div>
    <div class="credits"><span>${c.channel} · ${c.end - c.start}초</span><a href="https://www.youtube.com/watch?v=${c.videoId}&t=${c.start}s" target="_blank" rel="noopener">YouTube에서 보기 ${icon('ExternalLink')}</a></div>
    ${line()}
    <div class="actions">${btn('speak', icon('Volume2') + '대사 듣기', 'secondary')}${btn('ready', icon('Mic') + '따라하기')}</div>
    <small class="hint">대사 듣기는 기기의 기본 음성으로 읽어 줘요.</small>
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
    ${btn('type', icon('Keyboard') + '글로 참여하기', 'link')}
    <small class="hint">녹음은 이 기기에서 이번 무대까지만 보관해요.<br>음성 인식 시 브라우저 제공사에 음성이 전송될 수 있어요.</small>`
}

function resetInput() {
  session++
  clearInterval(clock)
  capture?.cancel()
  capture = null
  if (take?.url) URL.revokeObjectURL(take.url)
  take = null
  $('audio')?.pause()
}
function finishRecording(result) {
  clearInterval(clock)
  capture = null
  sound('done')
  if (result.error) {
    choices(result.error)
    return
  }
  take = result
  review()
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

function review() {
  const typed = !take
  const edit = typed || take.score === null
  $('.controls').innerHTML = `
    ${typed ? '' : `<audio controls src="${take.url}" aria-label="녹음 미리 듣기"></audio>`}
    ${
      edit
        ? `<label class="entry">${typed ? '원어 대사를 입력해 주세요.' : '음성 인식이 안 됐어요. 녹음한 내용을 입력해 주세요.'}
      <input id="transcript" maxlength="160" lang="${current().lang}" autocomplete="off" placeholder="여기에 입력하세요"></label>`
        : `<p class="heard">${take.silent ? '소리가 들리지 않아요. 이대로 제출하면 0점이에요.' : esc(take.transcript)}</p>`
    }
    <div class="actions">
      ${btn('retry', typed ? '취소' : '다시 녹음', 'secondary')}
      ${btn('submit', turn + 1 < count ? '다음 차례' : '공연 시작', 'primary', edit ? 'disabled' : '')}
    </div>`
  if (edit) {
    const input = $('#transcript')
    input.oninput = () => {
      $('[data-act=submit]').disabled = !input.value.trim()
    }
    if (typed) input.focus()
  }
}
function submit() {
  const c = current()
  const text = $('#transcript')?.value.trim()
  if (!take) take = { transcript: text, seconds: 0, score: null, typed: true }
  if (take.score === null) {
    take.transcript = text
    take.score = scoreText(text, c.line, take.seconds, c.duration)
  }
  takes.push(take)
  take = null
  $('audio')?.pause()
  if (++turn < count) {
    sound('done')
    recordScreen()
  } else {
    turn = 0
    perform()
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
    <div class="caption">${item.typed ? esc(item.transcript) : '녹음 재생 중…'}</div>
    <div class="verdict" aria-live="polite"></div>
  </section>`)
  const actor = $('.solo')
  const reveal = () => {
    if (!actor.isConnected) return
    actor.classList.remove('sing')
    const score = item.score
    const band = Math.min(4, Math.floor(score / 20))
    const cheers = ['토마토 세례!', '조금 더 힘내요!', '박수를 보내요!', '빛나는 연기!', '꽃길의 주인공!']
    $('.caption').textContent = item.silent ? '소리가 없었어요' : item.transcript
    $('.verdict').innerHTML = `
      <div class="points"><strong class="score">${score}점</strong> ${cheers[band]}</div>
      <div class="actions">
      ${item.typed ? '' : btn('replay', icon('RotateCcw') + '다시 듣기', 'secondary')}
      ${btn('next', (turn + 1 < count ? '다음 공연' : stage + 1 < rounds ? '다음 무대' : '결과 보기') + icon('ChevronRight'))}
      </div>`
    celebrate(score)
  }
  if (item.typed) {
    setTimeout(reveal, 1050)
    return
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
  dispose()
  stage++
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
export function dispose() {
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
    case 'loadVideo':
      showVideo(current(), true)
      break
    case 'speak':
      speak(current())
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
    case 'type':
      review()
      break
    case 'retry':
      resetInput()
      choices()
      break
    case 'submit':
      submit()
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
