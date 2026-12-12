import { $, btn, icon } from './ui.js'

let api, player, waiting
function loadPlayer() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!api)
    api = new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = () => resolve(window.YT)
      const script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.onerror = () => {
        api = undefined
        script.remove()
        reject()
      }
      document.head.append(script)
    })
  return api
}

export function stopVideo() {
  clearTimeout(waiting)
  player?.destroy()
  player = undefined
  window.speechSynthesis?.cancel()
}

export function showVideo(c, direct = false) {
  stopVideo()
  const box = $('.video')
  // Native embed without the JS API if the API script was blocked.
  if (direct) {
    const frame = document.createElement('iframe')
    frame.title = c.title + ' · ' + c.scene
    frame.src =
      'https://www.youtube-nocookie.com/embed/' +
      c.videoId +
      '?' +
      new URLSearchParams({
        start: c.start,
        end: c.end,
        rel: 0,
        playsinline: 1,
        hl: 'ko',
      })
    frame.allow = 'encrypted-media; fullscreen; picture-in-picture'
    box.replaceChildren(frame)
    return
  }
  function unavailable() {
    if (!box.isConnected || box.querySelector('.videoFallback')) return
    stopVideo()
    box.innerHTML = `<div class="videoFallback">${icon('MonitorPlay')}
      <div>영상을 불러오지 못했어요.</div>
      ${btn('loadVideo', icon('RefreshCw') + '다시 시도', 'glass help')}</div>`
  }
  box.innerHTML = '<div>유튜브 영상을 준비하고 있어요…</div>'
  waiting = setTimeout(unavailable, 10000)
  loadPlayer()
    .then((YT) => {
      if (!box.isConnected || box.querySelector('.videoFallback')) return
      box.innerHTML = '<div id="film"></div>'
      player = new YT.Player('film', {
        host: 'https://www.youtube-nocookie.com',
        videoId: c.videoId,
        playerVars: {
          start: c.start,
          end: c.end,
          rel: 0,
          playsinline: 1,
          hl: 'ko',
          origin: location.origin,
        },
        events: {
          onReady: (e) => {
            if (!box.isConnected) return
            clearTimeout(waiting)
            e.target.getIframe().title = c.title + ' · ' + c.scene
          },
          onError: unavailable,
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.PLAYING) window.speechSynthesis?.cancel()
            if (e.data === YT.PlayerState.ENDED) {
              e.target.cueVideoById({ videoId: c.videoId, startSeconds: c.start, endSeconds: c.end })
            }
          },
        },
      })
    })
    .catch(unavailable)
}

export function speak(c) {
  player?.pauseVideo?.()
  if (!player && $('.video iframe')) showVideo(c, true)
  const speech = window.speechSynthesis
  speech?.cancel()
  const label = $('.hint')
  const failed = () => {
    label.textContent = '이 기기에서는 음성 예시를 들을 수 없어요.'
  }
  if (!speech || !window.SpeechSynthesisUtterance) {
    failed()
    return
  }
  const utterance = new SpeechSynthesisUtterance(c.line)
  utterance.lang = c.lang
  utterance.rate = 0.9
  utterance.onerror = (e) => {
    if (!['interrupted', 'canceled'].includes(e.error)) failed()
  }
  speech.speak(utterance)
}
