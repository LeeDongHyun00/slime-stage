import { $, icon } from './ui.js'

let clip, media, player, api, played, cue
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
  player?.destroy?.()
  player = null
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
            if (media === frame)
              status('외부 재생이 제한됐어요. 아래 출처에서 확인하거나 다른 장면을 골라 주세요.')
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
  player?.destroy?.()
  player = null
  if (media instanceof HTMLMediaElement) {
    media.pause()
    media.removeAttribute('src')
    media.load()
  } else media?.remove()
  media = null
  clip = null
}

export function showVideo(c) {
  stopVideo()
  clip = c
  played = false
  cue = c.excerpt?.start || 0
  if (c.excerpt) return embed(false, false, cue)
  media = c.original ? $('.video video') : new Audio()
  media.onerror = () => {
    if (media?.hasAttribute('src')) status('파일을 불러오지 못했어요. 다시 재생해 주세요.')
  }
  media.src = c.file
}

export function playVideo(muted = false) {
  if (!clip) return
  status('')
  if (clip.excerpt) {
    const { id, start, end } = clip.excerpt
    const from = muted ? cue : start
    if (player?.loadVideoById) {
      if (muted) player.mute()
      else player.unMute()
      player.loadVideoById({ videoId: id, startSeconds: from, endSeconds: end })
    } else embed(muted, true, from)
  } else if (!muted || clip.original) {
    if (media.error) media.load()
    media.currentTime = 0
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
