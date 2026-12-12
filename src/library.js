import { $, esc, btn, icon, modal, dialogue } from './ui.js'
import { clips, films, genres, hasScene, videoKind, setSessionVideos, clearSessionVideos } from './clips.js'
import { showVideo, stopVideo, playVideo } from './video.js'
import { importSources } from './browser-sources.js'
import './library.css'

const catalogue = () => [...clips, ...films]
const categories = [...genres.slice(1), '원음']
const tabOf = (c) => c.genre || 4
const link = (url, title) =>
  `<a rel="noopener noreferrer" target="_blank" href="${esc(url)}">${esc(title)}${icon('ExternalLink')}</a>`
const download = (url, title, name) =>
  `<a class="save" href="${esc(url)}" download="${esc(name)}">${icon('Download')}${esc(title)}</a>`
const takeButton = (id, text, extra = '') => btn('pick', text, extra, `data-id="${esc(id)}"`)

let tab = 1,
  filter = '',
  scroll = 0,
  preview,
  loading

function release() {
  if (preview) stopVideo()
  preview = null
  loading?.abort()
  loading = null
}

function open() {
  if (!$('dialog').open) {
    modal('명대사 모음', '<div class="shelf"></div>')
    $('dialog').addEventListener(
      'close',
      () => {
        release()
        if (!$('dialog').open) $('.shelf')?.replaceChildren()
      },
      { once: true },
    )
  }
  release()
}
export function showLibrary(category = 1, keep = false) {
  open()
  tab = category
  if (!keep) {
    filter = ''
    scroll = 0
  }
  $('.shelf').innerHTML = `
    <div class="genres options" role="group" aria-label="작품 장르">${categories
      .map((label, i) =>
        btn(
          'library',
          label + ' ' + (i === 3 ? films.length : clips.filter((c) => c.genre === i + 1).length),
          'option',
          `aria-pressed="${tab === i + 1}" data-i="${i + 1}"`,
        ),
      )
      .join('')}</div>
    <div class="find-row"><label>${icon('Search')}<input type="search" placeholder="작품이나 대사 찾기" aria-label="작품이나 대사 찾기" value="${esc(filter)}"></label>
    ${btn('manage', icon('FolderInput') + '영상 관리', 'manage')}</div>
    ${tab === 4 ? `<div class="pack">${download('./open-movies.zip', '원음 영상 5편 모두 받기', 'open-movies.zip')}</div>` : ''}
    <ol class="catalog"></ol>`
  const search = $('.shelf input')
  search.oninput = () => {
    filter = search.value
    scroll = 0
    draw()
  }
  draw()
}

function draw() {
  const normalize = (s) => s.normalize('NFC').toLowerCase().replace(/\s/g, '')
  const visible = catalogue().filter(
    (c) =>
      tabOf(c) === tab &&
      normalize([c.title, c.line, c.searchLine, c.reading, c.translation].join('')).includes(
        normalize(filter),
      ),
  )
  visible.sort((a, b) => Number(hasScene(b)) - Number(hasScene(a)))
  $('.catalog').innerHTML =
    visible
      .map(
        (c) => `
    <li data-clip="${c.id}">
      ${takeButton(c.id, `<span><small>${esc(c.title)} <em class="${hasScene(c) ? 'matched' : ''}">${videoKind(c)}</em></small><span lang="${c.lang || 'en'}">${esc(c.line)}</span>${c.reading ? `<span class="reading" lang="ko">${esc(c.reading)}</span>` : ''}</span>${icon('ChevronRight')}`, 'quote')}
      <div class="entry-tools">
        ${btn('preview', icon('Play') + '미리보기', 'preview-link', `data-id="${c.id}" aria-label="${esc(c.title)} 미리보기"`)}
        ${c.original ? download(c.file, c.range ? '원본 저장' : 'MP4 저장', c.id + '.mp4') : c.ja && !hasScene(c) ? '' : link(c.video, hasScene(c) ? '원영상' : '관련 영상')}
        ${c.licenseURL ? link(c.licenseURL, 'CC BY') : link(c.source, '문구 출처')}
      </div>
    </li>`,
      )
      .join('') || '<li class="no-results">이 장르에 일치하는 대사가 없어요.</li>'
  $('.catalog').scrollTop = scroll
}

export function previewClip(id) {
  const c = catalogue().find((c) => c.id === id)
  if (!c) return
  if ($('.catalog')) scroll = $('.catalog').scrollTop
  open()
  tab = tabOf(c)
  preview = c
  const source = !hasScene(c)
    ? c.ja
      ? '일본어 발음 예시'
      : '한국어 발음 예시'
    : c.excerpt
      ? link(c.video, c.excerpt.channel)
      : c.licenseURL
        ? link(c.licenseURL, c.credit.split(' · ')[0])
        : '내 영상'
  $('.shelf').innerHTML = `<section class="preview-scene">
    <div class="preview-title">${btn('list', icon('ArrowLeft') + '목록', 'manage')}<strong>${esc(c.title)}</strong></div>
    <div class="video">${c.original ? `<video aria-label="${esc(c.title)}" playsinline disablepictureinpicture disableremoteplayback preload="auto"></video>` : ''}</div>
    <div class="credits"><span>${source}</span><span>${videoKind(c)}</span></div>
    <small class="video-note" role="status"></small>
    ${dialogue(c)}
    <div class="actions">${btn('playVideo', icon('Play') + '재생', 'secondary')}${takeButton(c.id, icon('Mic') + '무대 선택', 'primary')}</div>
    ${!hasScene(c) ? '<small class="preview-note">대사 구간을 확인하지 못해 발음 예시로 연습해요.</small>' : ''}
    ${c.original ? download(c.file, c.range ? '영상 원본 저장' : 'MP4 저장', c.id + '.mp4') : ''}
  </section>`
  showVideo(c)
}

function manage() {
  if ($('.catalog')) scroll = $('.catalog').scrollTop
  open()
  const session = clips.filter((c) => c.range)
  $('.shelf').innerHTML = `<section class="media-settings">
    <div class="preview-title">${btn('list', icon('ArrowLeft') + '목록', 'manage')}<strong>영상 관리</strong></div>
    <div class="shelf-box">
    <h3>영상 내려받기</h3>
    <small>원음 더빙 5편을 MP4로 저장해요. 유튜브 영상은 공식 플레이어에서 볼 수 있어요.</small>
    ${download('./open-movies.zip', '원음 영상 5편과 출처 · ZIP', 'open-movies.zip')}
    ${download('./media.json', '영상 정보와 재생 링크 · JSON', 'media.json')}
    </div>
    <div class="shelf-box">
    <h3>대사에 영상 연결하기</h3>
    <small>사용 권한이 있는 MP4의 직접 주소와 재생 구간을 JSON으로 불러와요. 이 탭에서만 적용되며 서버로 보내지 않아요.</small>
    <details><summary>목록 형식과 용량</summary>
      <pre>${esc(JSON.stringify([{ id: 'anime-01', source: 'https://example.org/clip.mp4', start: 1, end: 4 }], null, 2))}</pre>
      <small>1~90개 · 구간 0.2~10초 · 파일당 16MB · 합계 128MB<br>HTTPS 직접 다운로드와 CORS 허용이 필요해요.</small>
    </details>
    <input type="file" hidden accept=".json,application/json">
    ${btn('importVideos', icon('FolderInput') + '목록 가져오기', 'secondary')}
    ${session.length ? btn('clearVideos', session.length + '개 연결 해제', 'manage') : ''}
    <small role="status"></small></div>
  </section>`
  const input = $('.media-settings input')
  const status = $('.media-settings [role=status]')
  input.onchange = async () => {
    const file = input.files[0]
    input.value = ''
    if (!file || loading) return
    const controller = (loading = new AbortController())
    const button = $('[data-act=importVideos]')
    button.disabled = true
    try {
      const items = await importSources(
        file,
        new Set(clips.map((c) => c.id)),
        (i, n) => {
          status.textContent = `영상 확인 중 · ${i} / ${n}`
        },
        controller.signal,
      )
      if (controller.signal.aborted) {
        items.forEach((c) => URL.revokeObjectURL(c.file))
        return
      }
      setSessionVideos(items)
      loading = null
      showLibrary(clips.find((c) => c.id === items[0].id).genre)
      $('.find-row').insertAdjacentHTML(
        'afterend',
        `<small role="status">${items.length}개 영상이 연결됐어요.</small>`,
      )
    } catch (e) {
      if (!controller.signal.aborted) status.textContent = e.message
    } finally {
      if (controller === loading) loading = null
      button.disabled = false
    }
  }
}
export function handleLibrary(button, choose) {
  const { act, i, id } = button.dataset
  switch (act) {
    case 'library':
      showLibrary(Number(i) || 1)
      break
    case 'list':
      showLibrary(tab, true)
      break
    case 'preview':
      previewClip(id)
      break
    case 'playVideo':
      if (!preview) return false
      playVideo()
      break
    case 'pick': {
      const clip = catalogue().find((c) => c.id === id)
      release()
      $('dialog').close()
      choose(clip)
      break
    }
    case 'manage':
      manage()
      break
    case 'importVideos':
      $('.media-settings input').click()
      break
    case 'clearVideos':
      clearSessionVideos()
      manage()
      break
    default:
      return false
  }
  return true
}
