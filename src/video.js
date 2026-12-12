import { $, btn, icon } from './ui.js'

let clip, media, player, api, played, cue, playbackTimer
let sources = [],
  selected = 0,
  mutedPlayback = false
const sourceChoice = new Map()
const failed = new Set()

function useSource(index, autoplay) {
  selected = index
  sourceChoice.set(clip.id, index)
  const source = sources[index]
  clip = { ...clip, excerpt: source }
  cue = source.start
  const channel = $('.credits a')
  if (channel) {
    channel.href = 'https://www.youtube.com/watch?v=' + source.id + '&t=' + source.start + 's'
    channel.textContent = source.channel + ' '
    channel.append(icon('ExternalLink'))
    channel.title = source.title
  }
  const label = $('.credits span:last-child')
  if (label) label.textContent = source.kind
  embed(mutedPlayback, autoplay, cue)
}

export function switchSource() {
  if (sources.length < 2 || !clip || mutedPlayback) return
  failed.clear()
  played = false
  useSource((selected + 1) % sources.length, false)
  const button = $('[data-act=playVideo]')
  if (button) button.innerHTML = icon('Play') + '재생'
  status(selected ? '같은 작품의 다른 영상이에요. 대사가 다를 수 있어요.' : '기본 영상을 선택했어요.')
}

function unavailable() {
  failed.add(selected)
  const next = sources.findIndex((_, i) => !failed.has(i))
  if (next >= 0) {
    useSource(next, played)
    status('영상이 제한되어 같은 작품의 다른 영상으로 전환했어요.')
  } else status('이 기기에서 재생이 제한됐어요. 영상 아래 채널 링크를 확인해 주세요.')
}

// Attach the documented API to the existing official frame for time seeking.
// Playback can still use the embed parameters if an extension blocks the API.
function playerApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!api)
    api = new Promise((resolve) => {
      window.onYouTubeIframeAPIReady = () => resolve(window.YT)
      const script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.onerror = () => resolve(null)
      document.head.append(script)
    })
  return api
}

function status(text) {
  const hint = $('.video-note')
  if (hint) hint.textContent = text
}

function embed(muted, autoplay, start) {
  const { id, end } = clip.excerpt
  const frame = document.createElement('iframe')
  frame.title = clip.title + ' · ' + clip.excerpt.channel
  frame.allow = 'autoplay; encrypted-media'
  frame.referrerPolicy = 'strict-origin-when-cross-origin'
  frame.src =
    'https://www.youtube-nocookie.com/embed/' +
    id +
    '?' +
    new URLSearchParams({
      origin: location.origin,
      enablejsapi: 1,
      controls: 0,
      disablekb: 1,
      fs: 0,
      rel: 0,
      playsinline: 1,
      hl: 'ko',
      start: Math.floor(start),
      end,
      autoplay: +autoplay,
      mute: +muted,
    })
  clearTimeout(playbackTimer)
  const previous = player
  player = null
  previous?.destroy?.()
  $('.video').replaceChildren(frame)
  media = frame
  playerApi()
    .then((YT) => {
      if (!YT || frame !== media || !frame.isConnected) return
      new YT.Player(frame, {
        host: 'https://www.youtube-nocookie.com',
        events: {
          onReady: ({ target }) => {
            if (media !== frame) return
            player = target
            if (muted) target.mute()
          },
          onError: () => {
            if (media === frame && frame.isConnected) unavailable()
          },
          onAutoplayBlocked: () => {
            if (media === frame) status('자동 재생이 차단됐어요. 영상에서 재생을 허용해 주세요.')
          },
          onStateChange: ({ data }) => {
            if (media === frame && data === 1) {
              played = true
              updateButton()
            }
          },
        },
      })
    })
    .catch(() => {})
}

function updateButton() {
  const button = $('[data-act=playVideo]')
  if (played && button) button.innerHTML = icon('RotateCcw') + '다시 듣기'
}

export function stopVideo() {
  clearTimeout(playbackTimer)
  const previous = player
  player = null
  previous?.destroy?.()
  if (media instanceof HTMLMediaElement) {
    media.onerror =
      media.onloadedmetadata =
      media.onplaying =
      media.ontimeupdate =
      media.onpause =
      media.onwaiting =
        null
    media.pause()
    media.removeAttribute('src')
    media.load()
  } else media?.remove()
  media = null
  clip = null
  sources = []
  failed.clear()
}

export function showVideo(c) {
  stopVideo()
  clip = c
  played = false
  cue = c.excerpt?.start || 0
  mutedPlayback = false
  if (c.excerpt) {
    sources = [
      c.excerpt,
      ...(c.excerpt.alternates || []).map((a) => ({
        ...a,
        start: 0,
        end: 40,
        kind: '대체 영상',
        timed: false,
      })),
    ]
    $('.credits .other-video')?.remove()
    if (sources.length > 1)
      $('.credits span:last-child').insertAdjacentHTML(
        'beforebegin',
        btn('switchSource', '다른 출처', 'other-video'),
      )
    return useSource(sourceChoice.get(c.id) || 0, false)
  }
  media = $('.video video')
  if (c.range) {
    const video = media
    const { start, end } = c.range
    video.onloadedmetadata = () => {
      video.currentTime = start
    }
    video.onplaying = () => {
      clearTimeout(playbackTimer)
      playbackTimer = setTimeout(
        () => {
          if (media === video) video.pause()
        },
        Math.max(0, end - video.currentTime) * 1000,
      )
    }
    video.ontimeupdate = () => {
      if (video.currentTime >= end) video.pause()
    }
    video.onpause = video.onwaiting = () => {
      if (media === video) clearTimeout(playbackTimer)
    }
  }
  media.onerror = () => {
    if (media?.hasAttribute('src')) status('파일을 불러오지 못했어요. 다시 재생해 주세요.')
  }
  media.src = c.file
}

export function playVideo(muted = false) {
  if (!clip) return
  mutedPlayback = muted
  status('')
  if (clip.excerpt) {
    const { id, start, end } = clip.excerpt
    const from = muted ? cue : start
    if (player?.loadVideoById) {
      if (muted) player.mute()
      else player.unMute()
      player.loadVideoById({ videoId: id, startSeconds: from, endSeconds: end })
    } else embed(muted, true, from)
  } else {
    if (media.error) media.load()
    media.currentTime = clip.range?.start || 0
    media.muted = muted
    media.play().catch((error) => {
      if (error.name !== 'AbortError') status('이 브라우저에서 재생할 수 없어요.')
    })
  }
  played = true
  updateButton()
}

// Cue a little before the line when the player taps during an untimed highlight.
export function pauseForMic() {
  if (clip.excerpt) {
    const t = player?.getCurrentTime?.()
    if (!clip.excerpt.timed && player?.getPlayerState?.() === 1 && Number.isFinite(t))
      cue = Math.max(clip.excerpt.start, Math.min(clip.excerpt.end - 1, t - 1.5))
    if (player?.pauseVideo) player.pauseVideo()
    else media?.remove()
  } else media?.pause()
}
export function endDub() {
  if (clip?.excerpt) {
    if (player?.pauseVideo) player.pauseVideo()
    else media?.remove()
  } else media?.pause()
}
