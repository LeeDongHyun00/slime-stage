import './style.css'
import { $, icon, btn, round, mascot, mic, modal } from './ui.js'
import { sound, setSound, setMusic, clearEffects } from './effects.js'
import { showLibrary, previewClip, handleLibrary } from './library.js'
import { setup, handleGame, dispose, chooseFirst } from './game.js'

import { openParty, partyButton, routeParty } from './party.js'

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
    <div class="start">
      ${btn('start', icon('Play') + '한 기기에서', 'primary')}
      ${btn('online', icon('Users') + '친구와 함께', 'primary online')}
    </div>
  `
  audioButtons()
}
function help() {
  modal(
    '게임 방법',
    `
  <ol class="steps">
    <li>${icon('Users')}<div>슬라임을 골라요<small>한 기기에선 1~4명, 친구와 함께는 방 코드나 초대 링크로 2~4명이 각자 접속해요.</small></div></li>
    <li>${icon('MonitorPlay')}<div>명대사를 들어요<small>재생을 누르면 대사 구간이 나와요. 일본 애니는 한글 발음을 보고 일본어로 따라 해요.</small></div></li>
    <li>${icon('Mic')}<div>녹음해요<small>온라인에서는 모두 녹음 준비를 누르면 동시에 시작해요. 한 기기로 놀 때는 마이크를 돌아가며 사용해요.</small></div></li>
    <li>${icon('Trophy')}<div>공연을 즐겨요<small>마지막 녹음이 도착하면 입장 순서대로 목소리를 듣고 점수를 확인해요. 발음 유사도와 리듬, 속도를 확인해 보세요!</small></div></li>
  </ol>
  <div class="bands">${['토마토', '종이 뭉치', '박수', '별', '꽃과 색종이'].map((s, i) => `<div>${s}<small>${i * 20}~${i === 4 ? 100 : i * 20 + 19}</small></div>`).join('')}</div>
  ${btn('close', '알겠어요')}`,
  )
}

document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-act]')
  if (!button || button.disabled) return
  const { act, i } = button.dataset
  if (act === 'online') return openParty(home)
  if (act.startsWith('room-')) return partyButton(button)
  if (!['sound', 'start', 'record', 'stop', 'playVideo', 'next', 'begin'].includes(act)) sound('click')
  if (
    handleLibrary(button, (clip) => {
      setMusic(false)
      chooseFirst(clip)
    })
  )
    return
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
function openFilm() {
  if ($('.lobby') && (location.hash === '#dub' || new URLSearchParams(location.search).get('mode') === 'dub'))
    handleGame('films')
}
window.addEventListener('hashchange', openFilm)
openFilm()
routeParty(home)
window.addEventListener('hashchange', () => {
  if ($('.lobby')) routeParty(home)
})
const route = new URLSearchParams(location.search)
if ($('.lobby')) {
  if (route.has('clip')) previewClip(route.get('clip'))
  else if (route.has('library'))
    showLibrary(Math.max(1, ['anime', 'drama', 'movie', 'films'].indexOf(route.get('library')) + 1))
}
