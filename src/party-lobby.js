import { Copy, Link2, Share2, Crown, UserRoundPlus, createElement } from 'lucide'
import { $, btn, round, esc, icon, mascot, animalNames, colors, hues, page } from './ui.js'
import { genres } from './clips.js'
import './party-lobby.css'

function glyph(symbol) {
  const node = createElement(symbol)
  node.setAttribute('aria-hidden', 'true')
  node.setAttribute('stroke-width', '2.5')
  return node.outerHTML
}

function choices(key, label, items, selected, offset = 0) {
  return `<div role="group" aria-label="${label}" class="options ${key === 'color' ? 'swatches' : ''}">
    ${items
      .map((text, i) => {
        const active = selected === i + offset
        const swatch = key === 'color'
        return `<button type="button" class="option" data-choice="${key}" data-value="${i + offset}" aria-pressed="${active}"
        ${swatch ? `aria-label="${text}" style="--h:${hues[i]}"` : ''}>${swatch ? (active ? icon('Check') : '') : text}</button>`
      })
      .join('')}
  </div>`
}

function cleanCode(value) {
  const code = value.match(/(?:#|[?&])room=([a-z0-9]{6})(?:$|[&#\s])/i)?.[1] || value
  return code
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 6)
}
const errorLine = '<p class="party-error" role="alert" data-room-error></p>'
const privacy =
  '<small class="party-privacy">녹음은 이 방에서만 공유하고 다음 무대나 게임 종료 시 삭제해요.</small>'

export function showEntrance(code = '') {
  const profile = { animal: 0, color: 0, genre: 0, rounds: 3 }
  const nickname = '슬라임' + Math.floor(1000 + Math.random() * 9000)
  page(
    `<section class="party-box panel party-entrance" aria-labelledby="party-title">
    <h2 id="party-title">친구와 함께</h2>
    <div class="party-tabs" role="group" aria-label="참가 방법">
      <button type="button" data-mode="create">${icon('Star')}방 만들기</button>
      <button type="button" data-mode="join">${glyph(Link2)}코드로 참가</button>
    </div>
    <div class="party-profile">
      <div class="party-avatar">${mascot(profile)}</div>
      <label class="party-name"><input id="roomName" aria-label="플레이어 이름" maxlength="12" autocomplete="off" value="${nickname}" placeholder="${nickname}">${icon('Pencil')}</label>
      ${choices('animal', '슬라임 모양', animalNames, profile.animal)}
      ${choices('color', '슬라임 색상', colors, profile.color)}
    </div>
    <div class="party-form">
      <div data-room-view="create">
        <div class="party-setting"><span>대사 장르</span>${choices('genre', '대사 장르', genres, profile.genre)}</div>
        <div class="party-setting"><span>스테이지</span>${choices('rounds', '스테이지 수', [1, 2, 3, 4, 5], profile.rounds, 1)}</div>
      </div>
      <div data-room-view="join">
        <label for="roomCode">초대 코드</label>
        <input id="roomCode" aria-label="초대 코드" autocapitalize="characters" spellcheck="false" autocomplete="off"
          placeholder="영문·숫자 6자리" value="${cleanCode(code)}" enterkeyhint="go">
      </div>
      ${errorLine}
      ${btn('room-create', icon('Users') + '초대 방 만들기')}
      ${btn('room-join', icon('Play') + '방에 참가하기')}
    </div>
    <div class="party-notes">
      <p>각자 기기에서 2~4명이 모두 준비하면 동시에 녹음해요. 평가는 입장 순서대로 진행해요.</p>
      ${privacy}
    </div>
  </section>`,
    round('room-exit', 'ArrowLeft', '처음으로'),
  )

  const panel = $('.party-entrance')
  const input = $('#roomCode')
  const name = $('#roomName')
  const create = panel.querySelector('[data-act="room-create"]')
  const join = panel.querySelector('[data-act="room-join"]')
  const clearError = () => {
    panel.querySelector('[data-room-error]').textContent = ''
  }

  function selectMode(mode) {
    for (const tab of panel.querySelectorAll('[data-mode]'))
      tab.setAttribute('aria-pressed', tab.dataset.mode === mode)
    for (const view of panel.querySelectorAll('[data-room-view]'))
      view.hidden = view.dataset.roomView !== mode
    create.hidden = mode !== 'create'
    join.hidden = mode !== 'join'
    join.disabled = input.value.length !== 6
    clearError()
  }

  panel.onclick = (event) => {
    const button = event.target.closest('button')
    if (!button) return
    const { mode, choice, value } = button.dataset
    if (mode) {
      selectMode(mode)
      if (mode === 'join' && !input.value) input.focus()
    }
    if (!choice) return
    profile[choice] = Number(value)
    for (const option of button.parentElement.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', option === button)
      if (choice === 'color') option.innerHTML = option === button ? icon('Check') : ''
    }
    if (choice === 'animal' || choice === 'color')
      panel.querySelector('.party-avatar').innerHTML = mascot(profile)
  }
  name.onfocus = () => name.select()
  input.oninput = () => {
    const normalized = cleanCode(input.value)
    if (input.value !== normalized) input.value = normalized
    join.disabled = normalized.length !== 6
    clearError()
  }
  panel.onkeydown = (event) => {
    if (event.isComposing || event.key !== 'Enter' || !event.target.matches('input')) return
    event.preventDefault()
    if (join.hidden) create.click()
    else if (input.value.length === 6) join.click()
    else input.focus()
  }
  selectMode(code ? 'join' : 'create')
}

export function readEntrance() {
  const value = (key) =>
    Number($(`.party-entrance [data-choice="${key}"][aria-pressed="true"]`).dataset.value)
  const name = $('#roomName')
  return {
    name: name.value.trim() || name.placeholder,
    animal: value('animal'),
    color: value('color'),
    genre: value('genre'),
    rounds: value('rounds'),
    code: cleanCode($('#roomCode').value),
  }
}

function seat(player, host, me, index) {
  if (!player) return `<li class="party-vacancy">${glyph(UserRoundPlus)}<span>빈자리</span></li>`
  const remove =
    host === me && player.id !== me
      ? btn(
          'room-remove',
          icon('X'),
          'party-remove',
          `data-id="${esc(player.id)}" title="내보내기" aria-label="${esc(player.name)} 내보내기"`,
        )
      : ''
  return `<li class="party-seat${player.id === me ? ' party-me' : ''}">
    ${mascot(player)}
    <div><small>${index + 1}P${player.id === host ? ' ' + glyph(Crown) + '방장' : ''}${player.id === me ? ' · 나' : ''}</small>
    <bdi>${esc(player.name)}</bdi></div>
    ${remove}
  </li>`
}

function inviteActions(panel, code, url) {
  const message = panel.querySelector('[data-invite-status]')
  const fallback = panel.querySelector('[data-invite-link]')
  async function copy(value) {
    fallback.hidden = true
    try {
      await navigator.clipboard.writeText(value)
      message.textContent = value === code ? '초대 코드를 복사했어요.' : '초대 링크를 복사했어요.'
    } catch {
      if (!panel.isConnected) return
      fallback.value = value
      fallback.hidden = false
      fallback.focus()
      fallback.select()
      message.textContent = '선택한 내용을 직접 복사해 주세요.'
    }
  }
  panel.querySelector('[data-copy="code"]').onclick = () => copy(code)
  panel.querySelector('[data-copy="link"]').onclick = () => copy(url)
  const share = panel.querySelector('[data-share]')
  share.hidden = !navigator.share
  share.onclick = async () => {
    try {
      await navigator.share({ title: '따라쟁이 슬라임', text: `같이 성대모사 해요! 초대 코드 ${code}`, url })
    } catch (error) {
      if (error.name !== 'AbortError') await copy(url)
    }
  }
}

export function showLobby(room, me, url) {
  const { players, code, host, genre, rounds } = room
  const isHost = host === me
  const canStart = players.length >= 2
  const roster = Array.from({ length: 4 }, (_, i) => seat(players[i], host, me, i)).join('')
  // Presence updates should not reset the page, focus or copy confirmation.
  const signature = JSON.stringify([code, genre, rounds, roster, url])
  if ($('.party-wait')?.rosterSignature === signature) return
  page(
    `<section class="party-box panel party-wait" aria-labelledby="party-title">
    <h2 id="party-title">공연 대기실</h2>
    <p class="party-settings">${esc(genres[genre])} · ${esc(rounds)}개 스테이지</p>
    <div class="party-ticket">
      <div>
        <span>초대 코드</span>
        <button type="button" data-copy="code" aria-label="초대 코드 복사">
          <strong data-invite-code>${esc(code)}</strong>${glyph(Copy)}
        </button>
      </div>
      <div class="party-share">
        <button type="button" data-copy="link">${glyph(Link2)}링크 복사</button>
        <button type="button" data-share>${glyph(Share2)}공유</button>
      </div>
      <input type="text" readonly hidden data-invite-link value="${esc(url)}" aria-label="복사할 초대 정보">
      <small data-invite-status role="status"></small>
    </div>
    <h3>${icon('Users')}참가자 ${players.length} / 4</h3>
    <ol class="party-roster">${roster}</ol>
    ${errorLine}
    ${isHost ? btn('room-start', icon('Play') + '게임 시작', 'primary', canStart ? '' : 'disabled') : ''}
    <div class="party-notes">
      <p>${isHost ? (canStart ? '모두 모였으면 게임을 시작해요.' : '친구가 한 명 더 오면 시작할 수 있어요.') : '방장이 시작하면 첫 무대로 이동해요.'}</p>
      ${privacy}
    </div>
  </section>`,
    round('room-exit', 'X', '방 나가기'),
  )
  const panel = $('.party-wait')
  panel.rosterSignature = signature
  inviteActions(panel, code, url)
}
