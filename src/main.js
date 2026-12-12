import './style.css'
import { $, esc, icon, btn, round, mascot, mic, modal } from './ui.js'
import { sound, setSound, setMusic, clearEffects } from './effects.js'
import { clips, genres } from './clips.js'
import { setup, handleGame, dispose, chooseFirst } from './game.js'

let effects = true
let music = false
function audioButtons() {
  $('.audio').innerHTML =
    round('sound', effects ? 'Volume2' : 'VolumeX', effects ? '효과음 끄기' : '효과음 켜기') +
    round('music', music ? 'Music4' : 'Music2', music ? '배경음악 끄기' : '배경음악 켜기')
  $('[data-act=music]').classList.toggle('muted', !music)
}
function home() {
  dispose()
  clearEffects()
  setMusic(music)
  const app = $('#app')
  app.className = 'lobby'
  app.innerHTML = `
    <div class="toolbar"><div class="audio"></div>
      <div class="books">
        ${btn('library', icon('BookOpen') + '<span>대사집</span>', 'glass help', 'aria-label="대사집"')}
        ${btn('help', icon('CircleHelp') + '<span>게임 방법</span>', 'glass help', 'aria-label="게임 방법"')}
      </div>
    </div>
    <div class="sparkles" aria-hidden="true">${Array.from({ length: 20 }, (_, i) => `<i style="left:${15 + ((i * 37) % 70)}%;top:${11 + ((i * 23) % 54)}%;animation-delay:-${i * 0.34}s"></i>`).join('')}</div>
    <h1><picture><source media="(max-aspect-ratio: 2/3)" srcset="./title-tall.webp"><img draggable="false" src="./title.webp" alt="따라쟁이 슬라임"></picture></h1>
    <p class="tagline">애니 · 드라마 · 영화 명대사 따라하기</p>
    <div class="cast">
    ${[1, 0, 2].map((i) => `<div class="actor a${i}">${mascot({ animal: i })}</div>`).join('')}
    ${mic}</div>
    ${btn('start', icon('Play') + '게임 시작', 'primary start')}
  `
  audioButtons()
}
function showLibrary(category = 1) {
  if (!$('dialog').open) {
    modal('명대사 모음', `<div class="shelf"></div>`)
  }
  const link = (url, title) =>
    `<a rel="noopener noreferrer" target="_blank" href="${esc(url)}">${title}${icon('ExternalLink')}</a>`
  $('.shelf').innerHTML = `
    <div class="genres options">${genres
      .slice(1)
      .map((g, i) =>
        btn('library', g + ' 30', 'option', `aria-pressed="${category === i + 1}" data-i="${i + 1}"`),
      )
      .join('')}</div>
    <small>대사를 고르면 첫 무대에서 연습할 수 있어요.<br>관련 영상에는 해당 대사가 없을 수도 있어요.</small>
    <ol class="catalog">${clips
      .map((c, i) =>
        c.genre === category
          ? `<li>${btn('pick', `<span><small>${esc(c.title)}</small>${esc(c.line)}</span>${icon('ChevronRight')}`, 'quote', `data-i="${i}"`)}
        <div>${link(c.source, '문구 출처')}${c.video ? link(c.video, '관련 영상') : ''}</div>
      </li>`
          : '',
      )
      .join('')}</ol>`
}
function help() {
  modal(
    '게임 방법',
    `
  <ol class="steps">
    <li>${icon('Users')}<div>슬라임을 골라요<small>한 기기에서 1~4명이 함께해요. 이름과 모양, 색깔을 정하고 최대 5개 무대에 도전해요.</small></div></li>
    <li>${icon('MonitorPlay')}<div>명대사를 들어요<small>장르를 고르고 슬라임의 연습 영상을 재생해요. 다시 듣기를 누르면 처음부터 볼 수 있어요.</small></div></li>
    <li>${icon('Mic')}<div>차례대로 녹음해요<small>한국어로 대사를 따라 하고 녹음 종료를 눌러요. 대사와 말하는 리듬을 자동으로 비교해요.</small></div></li>
    <li>${icon('Trophy')}<div>공연을 즐겨요<small>모두 녹음하면 한 명씩 무대에 나와요. 관객의 반응과 점수를 확인해 보세요!</small></div></li>
  </ol>
  <div class="bands">${['토마토', '종이 뭉치', '박수', '별', '꽃과 색종이'].map((s, i) => `<div>${s}<small>${i * 20}~${i === 4 ? 100 : i * 20 + 19}</small></div>`).join('')}</div>
  ${btn('close', '알겠어요')}`,
  )
}

document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-act]')
  if (!button || button.disabled) return
  const { act, i } = button.dataset
  if (!['sound', 'start', 'record', 'stop', 'playVideo', 'next', 'begin'].includes(act)) sound('click')
  switch (act) {
    case 'sound':
      effects = !effects
      setSound(effects)
      audioButtons()
      sound('click')
      break
    case 'music':
      music = !music
      setMusic(music)
      audioButtons()
      break
    case 'library':
      showLibrary(Number(i) || 1)
      break
    case 'pick':
      $('dialog').close()
      setMusic(false)
      chooseFirst(clips[Number(i)])
      break
    case 'help':
      help()
      break
    case 'close':
      $('dialog').close()
      break
    case 'start':
      sound('start')
      setMusic(false)
      setup()
      break
    case 'quit':
      modal(
        '공연을 끝낼까요?',
        `<p>지금까지의 점수와 녹음이 사라져요.</p><div class="actions">${btn('close', '계속하기', 'secondary')}${btn('home', '처음으로')}</div>`,
      )
      break
    case 'home':
      $('dialog').close()
      home()
      break
    default:
      handleGame(act, Number(i))
  }
})
home()
