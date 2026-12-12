import { $, esc, icon } from './ui.js'
import { hasScene } from './clips.js'

let clip, media, player, api, playbackTimer, watchdog, guide, audioOnly, detachClock

function status(text) {
  const hint = $('.video-note')
  if (hint) hint.textContent = text
}

function timecode(seconds) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

// The idle screen is part of the game. A playing iframe is never cropped or covered.
function slate() {
  const box = $('.video')
  if (!box || !clip?.excerpt) return
  const { start, end } = clip.excerpt
  const label = audioOnly ? (clip.ja ? '일본어 발음 연습' : '우리말 발음 연습') : '명대사 상영관'
  const detail = audioOnly ? clip.duration.toFixed(1) + '초' : timecode(start) + ' – ' + timecode(end)
  box.classList.add('cinema')
  box.innerHTML = `<div class="slate" aria-label="${label}">
    <div class="projection">${icon(audioOnly ? 'Volume2' : 'Clapperboard')} ${label}</div>
    <strong>${esc(clip.title)}</strong>
    <div class="cue-time">${detail}</div>
  </div>`
}

function clearPlayback() {
  detachClock?.()
  detachClock = null
  clearTimeout(playbackTimer)
  clearTimeout(watchdog)
  const previous = player
  player = null
  const node = media
  media = null
  // Set media to null first. A late end event must never affect the next turn.
  previous?.destroy?.()
  if (node instanceof HTMLIFrameElement) node.remove()
  if (node instanceof HTMLMediaElement) {
    node.onerror =
      node.onloadedmetadata =
      node.onplaying =
      node.ontimeupdate =
      node.onpause =
      node.onwaiting =
        null
    node.pause()
    node.removeAttribute('src')
    node.load()
  }
}

function resetFrame() {
  clearPlayback()
  slate()
}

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

function updateButton(label = '다시 듣기') {
  const button = $('[data-act=playVideo]')
  if (button) button.innerHTML = icon('RotateCcw') + label
}

function unavailable() {
  // A generic trailer or another language is never substituted for the line.
  audioOnly = true
  resetFrame()
  updateButton('발음 듣기')
  status('이 기기에서 영상이 열리지 않아요. 발음 예시로 연습할 수 있어요.')
}

function embed(muted, clock) {
  clearPlayback()
  const { id, start, end } = clip.excerpt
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
      hl: clip.lang || 'ko',
      start: Math.floor(start),
      end: Math.ceil(end),
      autoplay: 1,
      mute: +muted,
    })
  media = frame
  const active = () => frame === media && frame.isConnected
  const duration = (end - start) * 1000
  const finish = () => {
    if (!active()) return
    resetFrame()
    clock?.('ended', end - start)
  }
  const failed = () => {
    if (!active()) return
    unavailable()
    clock?.('error')
  }
  // The URL also carries both cue boundaries if the IFrame API is blocked.
  watchdog = setTimeout(clock ? failed : finish, duration + 12000)
  frame.onerror = failed
  $('.video').replaceChildren(frame)
  playerApi()
    .then((YT) => {
      if (!active()) return
      if (!YT) {
        clock?.('error')
        return
      }
      let aligned = false
      function checkTime() {
        if (!active()) return
        const time = player?.getCurrentTime?.()
        if (Number.isFinite(time) && time >= end - 0.03) return finish()
        if (clock && Number.isFinite(time)) {
          if (muted && player.isMuted?.() === false) player.mute()
          if (time >= start - 0.03) clock('playing', Math.max(0, time - start))
          else clock('waiting')
        }
        if (active()) playbackTimer = setTimeout(checkTime, clock ? 40 : 75)
      }
      new YT.Player(frame, {
        host: 'https://www.youtube-nocookie.com',
        events: {
          onReady: ({ target }) => {
            if (!active()) return
            player = target
            if (muted) target.mute()
          },
          onError: failed,
          onAutoplayBlocked: () => {
            if (!active()) return
            if (muted) return clock ? failed() : finish()
            status('브라우저가 재생을 멈췄어요. 아래 다시 듣기를 눌러 주세요.')
          },
          onStateChange: ({ data, target }) => {
            if (!active()) return
            if (data === 0) return finish()
            clearTimeout(playbackTimer)
            if (data !== 1) {
              clock?.('waiting')
              return
            }
            player = target
            // YouTube sometimes seeks to a keyframe before the requested line.
            const current = target.getCurrentTime?.()
            if (!aligned && Number.isFinite(current) && current < start - 0.2) {
              aligned = true
              target.seekTo?.(start, true)
            }
            clearTimeout(watchdog)
            watchdog = setTimeout(clock ? failed : finish, duration + 12000)
            checkTime()
          },
        },
      })
    })
    .catch(() => {
      if (active()) clock?.('error')
    })
}

function stopGuide() {
  if (guide) {
    guide.onended = guide.onerror = null
    guide.pause()
    guide = null
  }
  $('.slate')?.classList.remove('speaking')
}

export function stopVideo() {
  stopGuide()
  clearPlayback()
  clip = null
}

export function showVideo(c) {
  stopVideo()
  clip = c
  audioOnly = !hasScene(c)
  status('')
  if (c.excerpt) {
    slate()
    if (!audioOnly) playerApi()
    return
  }
  media = $('.video video')
  if (c.range) {
    const video = media
    const { start, end } = c.range
    video.onloadedmetadata = () => {
      video.currentTime = start
    }
    // A seek or a slow decoder can put the picture behind the wall clock.
    // Recheck the media position before pausing so the range really ends.
    const checkEnd = () => {
      if (media !== video || video.paused || video.seeking) return
      clearTimeout(playbackTimer)
      const remaining = end - video.currentTime
      if (remaining <= 0.01) video.pause()
      else playbackTimer = setTimeout(checkEnd, Math.max(12, (remaining * 1000) / video.playbackRate))
    }
    video.onplaying = video.ontimeupdate = checkEnd
    video.onpause = video.onwaiting = () => {
      if (media === video) clearTimeout(playbackTimer)
    }
  }
  media.onerror = () => {
    if (media?.hasAttribute('src')) status('파일을 불러오지 못했어요. 다시 재생해 주세요.')
  }
  media.src = c.file
}

// Send positions relative to the requested scene. Buffering, seeking and a
// slow initial decode must not advance the microphone track.
function observeVideo(video, range, clock) {
  const start = range?.start || 0
  const controller = new AbortController()
  const on = (type, fn) => video.addEventListener(type, fn, { signal: controller.signal })
  let timer
  const detach = () => {
    clearInterval(timer)
    controller.abort()
  }
  const finish = (event) => {
    detach()
    clock(event, video.currentTime - start)
  }
  const tick = () => {
    if (video.ended || (range && video.currentTime >= range.end - 0.025)) return finish('ended')
    if (video.seeking || video.paused || video.readyState < 2) return clock('waiting')
    clock('playing', Math.max(0, video.currentTime - start))
  }
  const pause = () => {
    clearInterval(timer)
    if (range && video.currentTime >= range.end - 0.05) return finish('ended')
    clock('waiting')
  }
  on('playing', () => {
    clearInterval(timer)
    timer = setInterval(tick, 35)
    tick()
  })
  for (const event of ['waiting', 'seeking', 'pause']) on(event, pause)
  on('ended', () => finish('ended'))
  on('error', () => finish('error'))
  return detach
}

export function playVideo(muted = false, clock) {
  if (!clip) return
  status('')
  stopGuide()
  if (audioOnly) {
    if (muted) return
    const audio = (guide = new Audio(clip.file))
    $('.slate')?.classList.add('speaking')
    audio.onended = stopGuide
    audio.play().catch(() => {
      if (audio === guide) {
        stopGuide()
        status('예시 음성을 불러오지 못했어요.')
      }
    })
  } else if (clip.excerpt) {
    if (player?.loadVideoById && !muted) {
      const { id, start, end } = clip.excerpt
      player.unMute()
      player.loadVideoById({ videoId: id, startSeconds: start, endSeconds: end })
    } else embed(muted, clock)
  } else {
    const video = media
    if (media.error) media.load()
    media.currentTime = clip.range?.start || 0
    media.muted = muted
    detachClock?.()
    detachClock = clock ? observeVideo(media, clip.range, clock) : null
    media.play().catch((error) => {
      if (video !== media || error.name === 'AbortError') return
      status('이 브라우저에서 재생할 수 없어요.')
      clock?.('error')
    })
  }
  updateButton()
}

export function pauseForMic() {
  detachClock?.()
  detachClock = null
  stopGuide()
  if (clip?.excerpt) resetFrame()
  else media?.pause()
}
export const endDub = pauseForMic
