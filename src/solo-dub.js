import { $, btn, dialogue, esc, icon, page } from './ui.js'
import { playVideo, showVideo, stopVideo } from './video.js'
import { planDub } from './dub-timing.js'
import './solo-dub.css'

export function sceneLength(c) {
  const range = c.range || c.excerpt || c
  return range.end > range.start ? range.end - range.start : c.duration
}

// The reference soundtrack in a film and a caption in a remote player both
// describe positions inside the *same* excerpt the player just watched.
function timing(c, item) {
  const { excerpt } = c
  const reference = excerpt
    ? {
        start: excerpt.speechStart == null ? undefined : excerpt.speechStart - excerpt.start,
        end: excerpt.speechEnd == null ? undefined : excerpt.speechEnd - excerpt.start,
      }
    : item.dub.reference
  return planDub({ ...item.dub, reference, clipLength: sceneLength(c) })
}

export function showDub(c, item, done) {
  const length = sceneLength(c)
  const { from, to, at, rate } = timing(c, item)
  const voice = new Audio(item.url)
  voice.preload = 'auto'
  voice.preservesPitch = true
  voice.defaultPlaybackRate = voice.playbackRate = rate
  const title = esc(c.title)
  const video = c.original
    ? `<video muted playsinline webkit-playsinline preload="auto" disablepictureinpicture disableremoteplayback aria-label="${title}"></video>`
    : ''
  page(`<section class="performance dub-show">
    <div class="dub-replay">
      <div class="badge">${icon('Mic')} 내 목소리로 더빙</div>
      <h2>${title}</h2>
      <div class="video">${video}</div>
      <div class="dub-track" aria-hidden="true"><i></i></div>
      ${c.local ? '' : dialogue(c)}
      <div class="dub-bar">
        <span role="status"></span>
        ${btn('skipDub', '점수 보기', 'glass')}
      </div>
    </div>
  </section>`)
  const panel = $('.dub-replay')
  const bar = panel.querySelector('.dub-track i')
  const status = panel.querySelector('[role=status]')
  const label = (text) => {
    if (status.textContent !== text) status.textContent = text
  }
  let closed = false
  let blocked = false
  let started = false
  let ended = false
  let heard = false
  let watchdog
  let lastPosition = -1
  let lastChange = performance.now()

  function stop() {
    if (closed) return
    closed = true
    clearInterval(watchdog)
    voice.onerror = voice.onended = voice.onplaying = null
    voice.pause()
    stopVideo()
  }

  function finish(unavailable = false) {
    if (closed) return
    stop()
    done(unavailable)
  }

  function askForTap() {
    blocked = true
    stopVideo()
    voice.pause()
    status.innerHTML = btn('resumeDub', icon('Play') + '내 더빙 재생', 'primary')
  }
  function playVoice() {
    voice.play().catch((error) => {
      if (closed || error.name === 'AbortError') return
      if (error.name === 'NotAllowedError') askForTap()
      else finish(true)
    })
  }

  function sync(event, time) {
    if (closed || blocked) return
    if (event === 'error') return finish(!heard)
    if (event === 'waiting') {
      voice.pause()
      label('영상 준비 중…')
      return
    }
    if (event === 'ended') {
      ended = true
      bar.style.transform = 'scaleX(1)'
      if (!started) return finish(true)
      if (voice.ended || voice.currentTime >= to - 0.04 || lastPosition >= at + (to - from) / rate)
        return finish()
      // Keep a long final syllable audible even if the picture ends first.
      if (voice.paused) playVoice()
      return
    }
    // A player may keep reporting PLAYING with a frozen time. Do not seek
    // back and replay the same syllable until the picture actually advances.
    if (time === lastPosition) return
    started = true
    lastChange = performance.now()
    lastPosition = time
    bar.style.transform = 'scaleX(' + Math.min(1, time / length) + ')'
    const target = from + (time - at) * rate
    if (target < from || target >= to) {
      voice.pause()
      label('내 더빙 재생 중')
      return
    }
    // Correct seeks and significant drift, but do not repeatedly seek on
    // the small clock fluctuations of a remote player.
    const drift = Math.abs(voice.currentTime - target)
    if (drift > (voice.paused ? 0.045 : 0.17)) voice.currentTime = target
    if (voice.paused && !voice.ended) playVoice()
    label('내 더빙 재생 중')
  }

  function begin() {
    blocked = started = ended = heard = false
    lastPosition = -1
    lastChange = performance.now()
    label('영상 준비 중…')
    showVideo(c)
    playVideo(true, sync)
  }
  voice.onplaying = () => {
    if (!voice.muted) heard = true
  }
  voice.onended = () => {
    if (ended) finish()
  }
  voice.onerror = () => finish(true)
  watchdog = setInterval(() => {
    if (blocked || closed) return
    if (ended && voice.currentTime >= to - 0.025) return finish()
    const stalled = performance.now() - lastChange
    if (!ended && started && stalled > 250) voice.pause()
    if (stalled > (ended ? 1000 + (to - from) * 1000 / rate : 6500)) finish(!heard)
  }, 120)

  begin()
  return {
    stop,
    skip: () => finish(),
    resume() {
      if (!blocked || closed) return
      // Start the same audio element within a direct user gesture on iOS.
      voice.muted = true
      voice
        .play()
        .then(() => {
          if (closed) return
          voice.pause()
          voice.currentTime = from
          voice.muted = false
          begin()
        })
        .catch(() => finish(true))
    },
  }
}
