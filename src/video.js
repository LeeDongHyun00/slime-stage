import { $, icon } from './ui.js'

export function stopVideo() {
  const video = $('.video video')
  if (video) {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}

export function showVideo(c) {
  const video = $('.video video')
  const play = $('[data-act=playVideo]')
  const message = $('.watch .hint')
  video.src = c.file
  video.onplaying = () => {
    play.innerHTML = icon('RotateCcw') + '다시 듣기'
    message.textContent = ''
  }
  video.onerror = () => {
    if (video.isConnected && video.hasAttribute('src'))
      message.textContent = '영상을 불러오지 못했어요. 다시 재생해 주세요.'
  }
}

export function playVideo() {
  const video = $('.video video')
  if (video.error) video.load()
  video.currentTime = 0
  video.play().catch((error) => {
    if (video.isConnected && error.name !== 'AbortError')
      $('.watch .hint').textContent = '영상을 재생하지 못했어요. 다시 시도해 주세요.'
  })
}
