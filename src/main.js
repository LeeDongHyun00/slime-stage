import './style.css'
import { $, icon, btn, round, mascot, mic, modal } from './ui.js'
import { sound, setSound, setMusic, clearEffects } from './effects.js'
import { setup, handleGame, dispose } from './game.js'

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
      ${btn('help', icon('CircleHelp') + '게임 방법', 'glass help')}
    </div>
    <div class="sparkles" aria-hidden="true">${Array.from({ length: 20 }, (_, i) => `<i style="left:${15 + ((i * 37) % 70)}%;top:${11 + ((i * 23) % 54)}%;animation-delay:-${i * 0.34}s"></i>`).join('')}</div>
    <h1><picture><source media="(max-aspect-ratio: 2/3)" srcset="./title-tall.webp"><img draggable="false" src="./title.webp" alt="따라쟁이 슬라임"></picture></h1>
    <p class="tagline">애니 명대사 따라하기</p>
    <div class="cast">
    ${[1, 0, 2].map((i) => btn('boop', mascot({ animal: i }), 'actor a' + i)).join('')}
    ${mic}</div>
    ${btn('start', icon('Play') + '게임 시작', 'primary start')}
  `
  audioButtons()
}
function help() {
  modal(
    '게임 방법',
    `
  <ol class="steps">
    <li>${icon('Users')}<div>슬라임을 골라요<small>한 기기에서 1~4명이 함께해요. 이름과 모양, 색깔을 정하고 최대 5개 무대에 도전해요.</small></div></li>
    <li>${icon('MonitorPlay')}<div>명장면을 감상해요<small>유튜브 영상을 재생하고 화면 속 대사를 들어요.</small></div></li>
    <li>${icon('Mic')}<div>차례대로 녹음해요<small>마이크에 원어로 대사를 따라 해요. 녹음이 어려우면 글로도 참여할 수 있어요.</small></div></li>
    <li>${icon('Trophy')}<div>공연을 즐겨요<small>모두 녹음하면 한 명씩 무대에 나와요. 대사와 말한 시간이 비슷할수록 높은 점수를 받아요!</small></div></li>
  </ol>
  <div class="bands">${['토마토', '종이 뭉치', '박수', '별', '꽃과 색종이'].map((s, i) => `<div>${s}<small>${i * 20}~${i === 4 ? 100 : i * 20 + 19}</small></div>`).join('')}</div>
  ${btn('close', '알겠어요')}`,
  )
}

document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-act]')
  if (!button || button.disabled) return
  const { act, i } = button.dataset
  if (!['sound', 'start', 'record', 'stop', 'submit', 'next', 'begin'].includes(act)) sound('click')
  switch (act) {
    case 'boop':
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        button.animate([{ translate: '0 0' }, { translate: '0 -23%' }, { translate: '0 0' }], {
          duration: 420,
          easing: 'ease-out',
        })
      break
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
