import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const action = (page, name) => page.locator(`[data-act="${name}"]`)
const scene = '.performance .dub-replay .video'
const modelWait = { timeout: 60000 }

test.beforeEach(async ({ page }) => {
  test.setTimeout(90000)
  await page.addInitScript(() => {
    if (window.top !== window) return
    const probe = (window.dubProbe = { plays: 0, heard: false })
    navigator.mediaDevices.getUserMedia = async () => {
      const context = (probe.input = new AudioContext())
      await context.resume()
      const destination = context.createMediaStreamDestination()
      const tone = context.createOscillator()
      tone.frequency.value = 523
      const volume = context.createGain()
      volume.gain.value = 0.16
      tone.connect(volume).connect(destination)
      tone.start(context.currentTime + 0.55)
      probe.track = destination.stream.getAudioTracks()[0]
      return destination.stream
    }

    // The recording is replayed through a detached audio element. Observe its
    // real clock rather than assuming a play() call guarantees audible output.
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (...args) {
      if (this instanceof HTMLAudioElement && this.src.startsWith('blob:')) {
        probe.voice = this
        probe.plays++
        this.addEventListener('playing', () => {
          probe.heard = true
          if (window.dubPlayer) {
            probe.sync = {
              voice: this.currentTime,
              rate: this.playbackRate,
              frame: window.dubPlayer.getCurrentTime(),
            }
          }
        }, { once: true })
      }
      return play.apply(this, args)
    }
  })
})

async function record(page, id) {
  await page.goto('/?clip=' + id)
  await action(page, 'pick').click()
  await recordStage(page)
}

async function recordStage(page) {
  await page.locator('[data-act="rounds"][data-i="1"]').click()
  await action(page, 'begin').click()
  await action(page, 'record').click()
  await expect(action(page, 'stop')).toBeVisible()
  await page.waitForFunction(() => window.dubProbe.input.currentTime > 3)
  await action(page, 'stop').click()
  await page.waitForFunction(() => window.dubProbe.track.readyState === 'ended')
  await page.evaluate(() => window.dubProbe.input.close())
  await expect(page.locator(scene)).toBeVisible(modelWait)
  await expect(page.locator('.performance .score')).toHaveCount(0)
}

async function waitForVoice(page, previousPlays = 0) {
  await page.waitForFunction((previous) => {
    const { plays, voice } = window.dubProbe
    return plays > previous && !voice.paused && !voice.muted && voice.volume > 0 && voice.currentTime > 0.15
  }, previousPlays)
}

async function checkVoice(page) {
  // The recording must be the injected mic, not the reference or a score jingle.
  const frequency = await page.evaluate(async () => {
    const bytes = await (await fetch(window.dubProbe.voice.src)).arrayBuffer()
    const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes)
    const data = audio.getChannelData(0)
    const from = Math.floor(data.length * 0.25)
    const end = Math.floor(data.length * 0.75)
    let rising = 0
    for (let i = from; i < end; i++) if (data[i - 1] <= 0 && data[i] > 0) rising++
    return (audio.sampleRate * rising) / (end - from)
  })
  expect(Math.abs(frequency - 523)).toBeLessThan(10)
}

test('solo movie plays the mic over the muted original, including replay on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await record(page, 'open-02')
  const video = page.locator(scene + ' video')
  const score = page.locator('.performance .score')
  for (const repeat of [false, true]) {
    const previous = repeat ? await page.evaluate(() => window.dubProbe.plays) : 0
    if (repeat) await action(page, 'replay').click()
    await waitForVoice(page, previous)
    await expect(video).toHaveAttribute('src', /films\/open-02\.mp4/)
    await expect(video).toHaveJSProperty('muted', true)
    await expect(video).toHaveJSProperty('controls', false)
    await expect(video).toHaveJSProperty('paused', false)
    await expect(score).toHaveCount(0)
    expect(await video.evaluate((v) => v.currentTime)).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await checkVoice(page)
    if (!repeat) {
      await page.screenshot({ path: test.info().outputPath('solo-film.png') })
    }
    if (repeat) await action(page, 'skipDub').click()
    await expect(score).toHaveText(/^\d+점$/, { timeout: 10000 })
    await expect(page.locator('.performance .slime')).toBeVisible()
    await expect(action(page, 'replay')).toContainText('더빙 다시 보기')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    expect(await page.evaluate(() => window.dubProbe.voice.paused)).toBe(true)
  }
  await action(page, 'next').click()
  await expect(page.locator('#results li')).toHaveCount(1)
})

test('solo voice waits for the embedded cue, pauses on buffering and resumes in place', async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/embed/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Scene</title>' }),
  )
  await page.addInitScript(() => {
    window.YT = {
      Player: class {
        constructor(frame, { events }) {
          const params = new URL(frame.src).searchParams
          let position = Number(params.get('start'))
          let since
          let state = -1
          this.mute = () => (this.muted = true)
          this.isMuted = () => this.muted
          this.getPlayerState = () => state
          this.getCurrentTime = () => position + (state === 1 ? (performance.now() - since) / 1000 : 0)
          this.stall = () => {
            position = this.getCurrentTime()
            state = 3
          }
          this.seekTo = (t) => {
            position = t
            since = performance.now()
          }
          this.emit = (data) => {
            this.seekTo(this.getCurrentTime())
            state = data
            events.onStateChange({ target: this, data })
          }
          events.onReady({ target: this })
          if (frame.closest('.dub-replay')) window.dubPlayer = this
          else this.emit(1)
        }
        destroy() {}
      },
    }
  })
  await record(page, 'anime-01')
  const frame = page.locator(scene + ' iframe')
  await expect(frame).toBeVisible()
  const url = new URL(await frame.getAttribute('src'))
  expect(url.pathname).toBe('/embed/njxatFON6Zg')
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ start: '302', end: '309', mute: '1' })
  await page.waitForFunction(() => window.dubPlayer?.isMuted())
  // Hold the player in its ready state to model a slow embed startup.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 450)))
  expect(await page.evaluate(() => window.dubProbe.heard)).toBe(false)
  await page.evaluate(() => window.dubPlayer.emit(1))
  await waitForVoice(page)
  const onset = await page.evaluate(async () => {
    const { sync, voice } = window.dubProbe
    const bytes = await (await fetch(voice.src)).arrayBuffer()
    const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes)
    const first = audio.getChannelData(0).findIndex((x) => Math.abs(x) > 0.05) / audio.sampleRate
    return sync.frame + (first - sync.voice) / sync.rate
  })
  // The clip starts at 302, while the first word starts at 302.919.
  expect(Math.abs(onset - 302.919)).toBeLessThan(0.2)
  await page.evaluate(() => window.dubPlayer.emit(3))
  await page.waitForFunction(() => window.dubProbe.voice.paused, null, { timeout: 1000 })
  const position = await page.evaluate(() => window.dubProbe.voice.currentTime)
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)))
  expect(await page.evaluate(() => window.dubProbe.voice.currentTime)).toBeCloseTo(position, 1)
  await page.evaluate(() => window.dubPlayer.emit(1))
  await page.waitForFunction((t) => window.dubProbe.voice.currentTime > t + 0.2, position)
  // Some embeds stop advancing their clock before any buffering notification.
  await page.evaluate(() => window.dubPlayer.stall())
  await page.waitForFunction(() => window.dubProbe.voice.paused, null, { timeout: 1200 })
  const starts = await page.evaluate(() => window.dubProbe.plays)
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 220)))
  expect(await page.evaluate(() => window.dubProbe.plays)).toBe(starts)
  await page.evaluate(() => window.dubPlayer.emit(1))
  await waitForVoice(page, starts)
  await checkVoice(page)
  await expect(page.locator('.performance .score')).toHaveText(/^\d+점$/, { timeout: 12000 })
  await expect(page.locator('.performance iframe')).toHaveCount(0)
})

test('when autoplay is blocked one tap restarts both tracks, and leaving stops them', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play
    let blockOnce = true
    HTMLMediaElement.prototype.play = function (...args) {
      if (blockOnce && this instanceof HTMLAudioElement && this.src.startsWith('blob:')) {
        blockOnce = false
        return Promise.reject(new DOMException('User gesture required', 'NotAllowedError'))
      }
      return play.apply(this, args)
    }
  })
  await record(page, 'open-02')
  await action(page, 'resumeDub').click()
  await waitForVoice(page)
  await expect(page.locator(scene + ' video')).toHaveJSProperty('paused', false)
  await page.setViewportSize({ width: 667, height: 375 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('solo-landscape.png') })
  await action(page, 'quit').click()
  await action(page, 'home').click()
  await expect(action(page, 'start')).toBeVisible()
  expect(await page.evaluate(() => window.dubProbe.voice.paused)).toBe(true)
  await expect(page.locator('.performance, video')).toHaveCount(0)
})

test('a user-imported film replays only the selected interval, with the mic for that interval', async ({ page }) => {
  const source = 'https://media.example.org/scene.mp4'
  await page.route(source, (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'video/mp4',
      body: readFileSync('public/films/open-02.mp4'),
    }),
  )
  await page.goto('/?library=anime')
  await action(page, 'manage').click()
  await page.locator('.shelf input[type=file]').setInputFiles({
    name: 'licensed.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([{ id: 'anime-01', source, start: 0.7, end: 3.9 }])),
  })
  await expect(page.locator('[data-clip="anime-01"]')).toContainText('가져온 영상')
  await page.locator('[data-clip="anime-01"] .quote').click()
  await recordStage(page)
  const video = page.locator(scene + ' video')
  await expect(video).toHaveAttribute('src', /^blob:/)
  await expect(video).toHaveJSProperty('muted', true)
  await waitForVoice(page)
  const time = await video.evaluate((v) => v.currentTime)
  expect(time).toBeGreaterThan(0.7)
  expect(time).toBeLessThan(3.9)
  await checkVoice(page)
  await expect(page.locator('.performance .score')).toBeVisible({ timeout: 6000 })
})
