import { genres, pickStages, films, available, hasScene, videoKind } from './clips.js'
import {
  $,
  esc,
  btn,
  icon,
  dialogue,
  round,
  page,
  modal,
  mascot,
  mic,
  animals,
  animalNames,
  hues,
  colors,
} from './ui.js'
import { celebrate, clearEffects, curtain, sound } from './effects.js'
import { startTake } from './voice.js'
import { prepareComparison, compareTake, cancelComparison, releaseModel } from './compare.js'
import { chooseVideo } from './local.js'
import { stopVideo, showVideo, playVideo, pauseForMic, endDub } from './video.js'
import { sceneLength, showDub } from './solo-dub.js'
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
  dubReplay,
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
let firstClip
export function chooseFirst(clip) {
  firstClip = clip
  genre = clip.genre
  setup()
}
export function setup() {
  const p = players[editing]
  const pool = firstClip?.translation ? films : available(genre)
  const limit = Math.min(5, pool.length + (firstClip && !hasScene(firstClip) ? 1 : 0))
  rounds = Math.min(rounds, limit)
  page(
    `<section class="panel setup">
    ${header('게임 준비')}
    <div class="genres options" role="group" aria-label="명대사 장르">${genres.map((g, i) => option('genre', i, genre, g)).join('')}</div>
    <div class="settings">
    ${firstClip ? btn('clearFirst', '첫 무대 · ' + esc(firstClip.title) + icon('X'), 'first-choice', 'aria-label="첫 무대 선택 해제"') : ''}
      <div><h3>${icon('Users')} 플레이어</h3><div class="options">${numbers('count', 4, count, '명')}</div></div>
      <div><h3>${icon('Clapperboard')} 스테이지</h3><div class="options">${numbers('rounds', limit, rounds, '')}</div></div>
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
    <div class="actions launch">
    ${btn('begin', firstClip ? '선택한 대사 시작' : icon('Play') + '명대사 시작')}
    ${!firstClip && !genre ? btn('films', icon('MonitorPlay') + '원음 더빙', 'secondary') : ''}
    </div>
    <div class="sources">${btn('local', icon('Clapperboard') + '내 영상으로 시작', 'link')}</div>
  </section>`,
    back,
  )
  const input = $('#playerName')
  input.oninput = () => {
    p.name = input.value
  }
  input.onfocus = () => input.select()
}

function begin(custom) {
  dispose(false)
  totals = Array(count).fill(0)
  stages = custom || pickStages(genre, rounds, firstClip, firstClip?.translation ? films : available(genre))
  rounds = stages.length
  firstClip = null
  stage = 0
  sound('start')
  watch()
}

function watch() {
  const c = current()
  resetInput()

  const source = !hasScene(c)
    ? c.ja
      ? '일본어 발음 예시'
      : '한국어 발음 예시'
    : c.excerpt
      ? `<a target="_blank" rel="noopener noreferrer" href="${esc(c.video)}">${esc(c.excerpt.channel)} ${icon('ExternalLink')}</a>`
      : c.local
        ? '내 영상'
        : c.range
          ? '이 기기에서 가져온 영상'
          : c.translation
            ? btn('credits', '원작 · ' + esc(c.credit.split(' · ')[0]), 'link')
            : '작품 영상'
  const info = c.excerpt ? videoKind(c) : (c.translation ? c.end - c.start : c.duration).toFixed(1) + '초'
  page(`<section class="panel watch" data-reference="${esc(c.file)}">
    <div class="scene-heading">${badge()}${header(esc(c.title))}</div>
    <div class="screen">
      <div class="video">${c.original ? `<video tabindex="-1" playsinline webkit-playsinline preload="auto" disablepictureinpicture disableremoteplayback aria-label="${esc(c.title)}"></video>` : ''}</div>
      <div class="credits"><span>${source}</span><span>${info}</span></div>
      <small class="video-note" role="status"></small>
    </div>
    <div class="dub">
      ${dialogue(c)}
      <div class="player">${icon('Mic')} ${name(turn)} 차례</div>
      <div class="controls" aria-live="polite"></div>
    </div>
  </section>`)
  showVideo(c)
  choices()
  prepareComparison(c)
}
function choices(message = '') {
  const c = current()
  const guidance = !hasScene(c)
    ? '대사 구간을 확인하지 못해 발음 예시로 연습해요.'
    : c.ja
      ? '한글 발음을 참고해 일본어로 따라 해요.'
      : c.excerpt?.language === 'en'
        ? '영어 장면을 보고 화면의 한국어 대사로 녹음해요.'
        : '녹음할 때 같은 구간을 소리 없이 다시 재생해요.'
  const canSwap =
    c.excerpt &&
    turn === 0 &&
    (stage + 1 < stages.length || available(genre).some((row) => !stages.some((s) => s.title === row.title)))
  $('.controls').innerHTML = `
    ${message ? `<p class="error">${esc(message)}</p>` : ''}
    <div class="actions">${btn('playVideo', icon('Play') + '재생', 'secondary')}
      ${btn('record', icon('Mic') + '녹음 시작', 'primary red')}</div>
    <small class="hint">${guidance}<br>${count === 1 && hasScene(c) ? '녹음을 마치면 내 목소리로 이 장면을 다시 봐요.' : '녹음은 기기 안에서만 채점해요.'}</small>
    ${canSwap ? btn('swap', '다른 장면 보기', 'swap link') : ''}
    ${c.excerpt && turn === 0 ? btn('changeFilm', '원음 더빙으로 바꾸기', 'swap link') : ''}`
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
  endDub()
  const credits = $('.watch .credits')
  if (credits) credits.inert = false
  clearInterval(clock)
  capture = null
  if (result.error) {
    showVideo(current())
    choices(result.error)
    return
  }
  const token = session
  const active = () => token === session
  const progress = (message) => {
    if (active())
      $('.controls').innerHTML = `<p class="checking">${esc(message)}</p>${btn('retry', '다시 녹음', 'link')}`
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
      showVideo(current())
      choices('이 기기에서 음성을 분석하지 못했어요. 다시 녹음해 주세요.')
    }
    return
  }
  takes.push(result)
  take = null
  if (++turn < count) {
    sound('done')
    watch()
  } else {
    turn = 0
    stopVideo()
    perform()
  }
}

async function record() {
  const token = ++session
  const c = current()
  const box = $('.controls')
  pauseForMic()
  const duration = sceneLength(c)
  const dub = count === 1 && hasScene(c) ? {} : null
  box.innerHTML = '<p>마이크를 준비하고 있어요…</p>' + btn('retry', '취소', 'link')
  try {
    const recorder = await startTake({
      duration,
      onLevel: (level) => box.style.setProperty('--level', level),
      onEnd: (result) => {
        if (dub) result.dub = dub
        if (token === session) finishRecording(result)
        else if (result.url) URL.revokeObjectURL(result.url)
      },
    })
    if (token !== session) {
      recorder.cancel()
      return
    }
    capture = recorder
    const trackStart = (event, position) => {
      if (event !== 'playing' || dub.captureOffset !== undefined) return
      dub.captureOffset = Math.max(0, (performance.now() - recorder.started) / 1000 - position)
    }
    playVideo(true, dub ? trackStart : undefined)
    const credits = box.closest('.watch').querySelector('.credits')
    if (credits) credits.inert = true
    const end = Date.now() + 1000 * Math.max(duration + 6, 10)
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
    if (token === session) {
      showVideo(c)
      choices(error.message)
    }
  }
}

function stopReplay() {
  dubReplay?.stop()
  dubReplay = null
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
  if (item.dub && !item.silent) {
    dubReplay = showDub(current(), item, (failed) => {
      dubReplay = null
      showPerformance(item, failed ? 'fallback' : 'scored')
    })
    return
  }
  showPerformance(item)
}
function showPerformance(item, mode) {
  page(`<section class="performance">
    <div class="performer">${badge()}${header(name(turn))}</div>
    <div class="solo entrance">${mascot(players[turn])}${mic}</div>
    <div class="caption" aria-live="polite">${mode === 'fallback' ? '영상에 연결할 수 없어 내 목소리만 재생해요.' : '녹음 재생 중…'}</div>
    <div class="verdict" aria-live="polite"></div>
  </section>`)
  const actor = $('.solo')
  const reveal = () => {
    if (!actor.isConnected) return
    actor.classList.remove('sing')
    const score = item.score
    const band = Math.min(4, Math.floor(score / 20))
    const cheers = ['토마토 세례!', '조금 더 힘내요!', '박수를 보내요!', '빛나는 연기!', '꽃길의 주인공!']
    const caption = $('.caption')
    if (item.details) {
      const { match, rhythm, pace } = item.details
      const metrics = [
        ['발음 유사도', match, '한 음절씩 또박또박 말해 봐요.'],
        ['리듬', rhythm, '대사 중간에 쉬는 곳을 맞춰 봐요.'],
        ['속도', pace, '대사를 시작하고 끝내는 시간을 맞춰 봐요.'],
      ]
      const weakest = metrics.reduce((a, b) => (a[1] <= b[1] ? a : b))
      caption.classList.add('breakdown')
      caption.innerHTML = `
        <div class="metrics">${metrics
          .map(([label, value]) => `<span style="--value:${value}%">${label} <b>${value}점</b></span>`)
          .join('')}</div>
        <p>${weakest[1] >= 85 ? '발음과 리듬, 속도까지 꼭 닮았어요!' : weakest[2]}</p>`
    } else if (item.mode === 'basic') {
      caption.textContent = '기본 음향 비교로 채점했어요.'
    } else {
      caption.textContent = item.silent ? '소리가 없었어요' : '목소리를 구분하기 어려웠어요'
    }
    $('.verdict').innerHTML = `
      <div class="points"><strong class="score">${score}점</strong> ${cheers[band]}</div>
      <div class="actions">
      ${btn('replay', icon('RotateCcw') + (mode ? '더빙 다시 보기' : '다시 듣기'), 'secondary')}
      ${btn('next', (turn + 1 < count ? '다음 공연' : stage + 1 < rounds ? '다음 무대' : '결과 보기') + icon('ChevronRight'))}
      </div>`
    celebrate(score)
  }
  if (mode === 'scored') return reveal()
  replay = new Audio(item.url)
  replay.onended = reveal
  replay.onplaying = () => actor.classList.add('sing')
  replay.onerror = () => {
    if (!actor.isConnected) return
    reveal()
    const message = $('.breakdown p') || $('.caption')
    message.textContent = '녹음을 재생할 수 없어요.'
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
  if (stage === rounds) {
    releaseModel()
    clearLocal()
  }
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
function clearLocal() {
  for (const c of stages || []) if (c.local) URL.revokeObjectURL(c.file)
}
export function dispose(unload = true) {
  if (unload) {
    clearLocal()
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
    case 'credits': {
      const c = current()
      if (c?.licenseURL && !capture)
        modal(
          '작품 정보',
          `<h3>${esc(c.title)}</h3><p>${esc(c.credit)}</p><p>장면을 발췌하고 크기와 음량을 조정했어요. 여백을 맞춰 다시 인코딩하고 한국어 번역을 더했어요.</p>
      <p><a href="${esc(c.source)}" rel="noopener noreferrer" target="_blank">원본 파일 ${icon('ExternalLink')}</a> · <a href="${esc(c.licenseURL)}" rel="noopener noreferrer" target="_blank">CC BY 이용 조건 ${icon('ExternalLink')}</a></p>
      <p><a href="${esc(c.file)}" download="${esc(c.id)}.mp4">영상 다운로드</a></p>
      ${btn('close', '닫기')}`,
        )
      break
    }
    case 'films':
      begin(pickStages(0, rounds, null, films))
      break
    case 'changeFilm': {
      if (turn === 0) {
        const unused = films.filter((f) => !stages.some((c) => c.id === f.id))
        if (unused.length) stages[stage] = unused[Math.floor(Math.random() * unused.length)]
        watch()
      }
      break
    }
    case 'local':
      chooseVideo(begin)
      break
    case 'swap': {
      if (turn !== 0) break
      const options = available(genre).filter((c) => !stages.some((s) => s.title === c.title))
      if (options.length) {
        stages[stage] = options[Math.floor(Math.random() * options.length)]
      } else if (stage + 1 < stages.length) {
        ;[stages[stage], stages[stage + 1]] = [stages[stage + 1], stages[stage]]
      } else break
      watch()
      break
    }
    case 'playVideo':
      playVideo()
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
      watch()
      break
    case 'replay':
      perform()
      break
    case 'skipDub':
      dubReplay?.skip()
      break
    case 'resumeDub':
      dubReplay?.resume()
      break
    case 'next':
      next()
      break
    case 'again':
      setup()
      break
  }
}
