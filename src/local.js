import { $, btn, modal } from './ui.js'
import './local.css'

const unreadable = '영상을 재생할 수 없어요. 이 브라우저에서 재생되는 MP4나 WebM 파일을 골라 주세요.'
const tooLong = '10초가 넘는 영상이에요. 따라 할 부분을 10초 이내로 잘라 주세요.'
const noAudio = '소리가 들리는 영상이 필요해요. 대사가 담긴 파일을 골라 주세요.'

// Check actual playback, not just the container MIME type. In particular,
// mobile cameras can produce clips in codecs the browser cannot display.
async function checkVideo(url, status, signal) {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.setAttribute('aria-hidden', 'true')
  status.append(video)
  let timer
  let fail
  try {
    return await new Promise((resolve, reject) => {
      fail = () => reject(new Error(unreadable))
      timer = setTimeout(fail, 12000)
      signal.addEventListener('abort', fail, { once: true })
      video.onerror = fail
      video.onloadedmetadata = () => {
        if (!video.videoWidth || !video.videoHeight) return fail()
        if (video.duration > 10 && Number.isFinite(video.duration)) reject(new Error(tooLong))
      }
      video.onplaying = () => {
        video.onplaying = null
        if (video.duration === Infinity) {
          // Some MediaRecorder WebMs omit the duration. Seeking past the
          // last frame lets the browser read the real end timestamp.
          video.onseeked = () => {
            if (video.currentTime > 10) reject(new Error(tooLong))
            else if (video.currentTime > 0) resolve(video.currentTime)
            else fail()
          }
          video.currentTime = 10.1
        } else if (video.duration > 0) resolve(video.duration)
        else fail()
      }
      video.src = url
      video.play().catch(fail)
    })
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', fail)
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
  }
}

async function checkAudio(file, signal) {
  // Use the same decoding path and sample rate as the voice comparison.
  let samples, timer, stop
  try {
    const context = new OfflineAudioContext(1, 1, 16000)
    const cancelled = new Promise((_, reject) => {
      stop = () => reject(new Error())
      timer = setTimeout(stop, 15000)
      signal.addEventListener('abort', stop, { once: true })
    })
    const data = await Promise.race([file.arrayBuffer(), cancelled])
    const audio = await Promise.race([context.decodeAudioData(data), cancelled])
    samples = audio.getChannelData(0)
  } catch {
    throw new Error('오디오를 읽을 수 없어요. 대사가 담긴 다른 영상으로 시도해 주세요.')
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
  if (!samples.some((v) => Math.abs(v) > 0.001)) throw new Error(noAudio)
}

function showError(message) {
  modal('영상을 확인해 주세요', `<p class="local-error"></p>${btn('close', '알겠어요')}`)
  $('.local-error').textContent = message
}

async function loadVideos(files, onSelect) {
  if (!files.length) return
  if (files.length > 5) return showError('한 번에 영상 1~5개를 선택해 주세요.')
  modal(
    '영상 확인 중',
    `<div class="local-check">
    <p role="status"></p><progress max="${files.length}" value="0"></progress>
    <small>선택한 영상은 이 기기에서만 사용해요.</small>
  </div>${btn('close', '취소', 'secondary')}`,
  )
  const dialog = $('dialog')
  const status = $('.local-check')
  const controller = new AbortController()
  const cancel = () => controller.abort()
  dialog.addEventListener('close', cancel, { once: true })
  const clips = []
  const urls = []
  const active = () => dialog.open && status.isConnected && !controller.signal.aborted
  try {
    // Process sequentially to keep mobile decoder and memory use low.
    for (const [index, source] of files.entries()) {
      status.querySelector('p').textContent =
        `${index + 1} / ${files.length} · 영상과 소리를 확인하고 있어요.`
      if (source.type && !source.type.startsWith('video/')) throw new Error(unreadable)
      const file = URL.createObjectURL(source)
      urls.push(file)
      const duration = await checkVideo(file, status, controller.signal)
      if (!active()) return
      if (duration > 10) throw new Error(tooLong)
      await checkAudio(source, controller.signal)
      if (!active()) return
      const title = source.name.replace(/\.[^.]+$/, '').trim()
      clips.push({
        title: Array.from(title).slice(0, 28).join('') || `내 영상 ${index + 1}`,
        id: 'local-' + file.split('/').pop(),
        local: true,
        file,
        original: true,
        duration,
        line: '영상을 보며 대사를 따라 해 보세요.',
        genre: 0,
      })
      status.querySelector('progress').value = clips.length
    }
  } catch (error) {
    if (active()) showError(`${clips.length + 1}번째 영상 · ${error.message}`)
    return
  } finally {
    dialog.removeEventListener('close', cancel)
    if (clips.length !== files.length) urls.forEach((url) => URL.revokeObjectURL(url))
  }
  dialog.close()
  onSelect(clips)
}

export function chooseVideo(onSelect) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'video/*'
  input.multiple = true
  input.hidden = true
  input.oncancel = () => input.remove()
  input.onchange = () => {
    const files = Array.from(input.files)
    input.remove()
    loadVideos(files, onSelect)
  }
  document.body.append(input)
  input.click()
}
