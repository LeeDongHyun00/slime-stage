import { expect, test } from '@playwright/test'

const action = (page, name, i) =>
  page.locator(`[data-act="${name}"]${i === undefined ? '' : '[data-i="' + i + '"]'}`)

const blockedUploads = new WeakMap()
const modelWait = { timeout: 60000 }
const strongMatch = /^(?:7[5-9]|[89]\d|100)점$/

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page, context, baseURL }) => {
  const appOrigin = new URL(baseURL).origin
  const uploads = []
  blockedUploads.set(page, uploads)
  await context.route(/^https?:/, (route) => {
    const request = route.request()
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) || request.postDataBuffer()) {
      uploads.push(request.method() + ' ' + request.url())
      return route.abort()
    }
    const url = new URL(request.url())
    if (url.origin === appOrigin) return route.continue()
    if (url.origin === 'https://www.youtube-nocookie.com' && url.pathname.startsWith('/embed/')) {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Clip</title>' })
    }
    if (url.hostname === 'www.youtube.com' && url.pathname === '/iframe_api') {
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    }
    return route.abort()
  })
  await page.addInitScript(() => {
    if (window !== window.top) return
    window.speechApiReads = []
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition']) {
      Object.defineProperty(window, key, {
        configurable: true,
        get() {
          window.speechApiReads.push(key)
          throw new Error('Unexpected speech service request')
        },
      })
    }

    // Only the microphone is synthetic. The game records and evaluates the
    // browser-decoded reference through its normal capture and inference path.
    window.takes = []
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      await context.resume()
      const destination = context.createMediaStreamDestination()
      let source
      let duration = 1
      if (window.micInput === 'reference') {
        const response = await fetch(window.referenceURL)
        source = context.createBufferSource()
        source.buffer = await context.decodeAudioData(await response.arrayBuffer())
        duration = source.buffer.duration
        source.connect(destination)
      } else {
        source = context.createOscillator()
        const gain = context.createGain()
        gain.gain.value = window.micInput === 'silence' ? 0 : 0.2
        source.connect(gain).connect(destination)
      }
      const track = destination.stream.getAudioTracks()[0]
      window.takes.push({ context, track, source, duration })
      return destination.stream
    }

    // Detached Audio elements don't bubble playback events to document.
    window.replays = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (...args) {
      const url = this.src
      if (this instanceof HTMLAudioElement && url.startsWith('blob:')) {
        this.addEventListener('playing', () => window.replays.push(url), { once: true })
      }
      return play.apply(this, args)
    }
  })
  await page.goto('/')
})

test.afterEach(async ({ page }) => {
  expect(blockedUploads.get(page)).toEqual([])
  expect(await page.evaluate(() => window.speechApiReads)).toEqual([])
})

async function checkEmbed(frame, path, muted) {
  await expect(frame).toBeVisible()
  await expect
    .poll(async () => {
      const url = new URL(await frame.getAttribute('src'))
      return {
        origin: url.origin,
        path: url.pathname,
        controls: url.searchParams.get('controls'),
        autoplay: url.searchParams.get('autoplay'),
        muted: url.searchParams.get('mute') === '1',
      }
    })
    .toEqual({ origin: 'https://www.youtube-nocookie.com', path, controls: '0', autoplay: '1', muted })
}

async function checkMatch(page) {
  await expect(page.locator('.score')).toHaveText(strongMatch, modelWait)
  await expect(page.locator('.performance .metrics')).toBeVisible()
}

async function oneStage(page, players) {
  await action(page, 'start').click()
  if (players === 2) await action(page, 'count', 2).click()
  await action(page, 'rounds', 1).click()
  await action(page, 'begin').click()
}

async function record(page, input, { touch = false, local = false } = {}) {
  const press = (name) => (touch ? action(page, name).tap() : action(page, name).click())
  const watch = page.locator('.watch')
  const screen = watch.locator('.video')
  const player = screen.locator(local ? 'video' : 'iframe')
  const replay = action(page, 'playVideo')
  await expect(watch).toHaveAttribute('data-reference', /\S+/, { timeout: 20000 })
  if (local) await expect(player).toBeVisible()
  else await expect(screen.locator('.slate')).toBeVisible()
  await expect(action(page, 'record')).toBeVisible()
  await expect(action(page, 'ready')).toHaveCount(0)
  await expect(action(page, 'type')).toHaveCount(0)
  await expect(replay).toBeVisible()
  const [box, button] = await Promise.all([screen.boundingBox(), replay.boundingBox()])
  expect(button.y).toBeGreaterThanOrEqual(box.y + box.height - 1)
  await watch.evaluate((stage, value) => {
    window.referenceURL = stage.dataset.reference
    window.micInput = value
  }, input)

  let path, boundaries
  if (local) {
    await expect(player).toHaveJSProperty('controls', false)
    await press('playVideo')
    await expect(player).toHaveJSProperty('muted', false)
    await expect(player).toHaveJSProperty('paused', false)
  } else {
    await press('playVideo')
    path = new URL(await player.getAttribute('src')).pathname
    expect(path).toMatch(/^\/embed\/[\w-]{11}$/)
    await checkEmbed(player, path, false)
    const q = new URL(await player.getAttribute('src')).searchParams
    boundaries = [q.get('start'), q.get('end')]
  }

  await press('record')
  await expect(action(page, 'stop')).toBeVisible({ timeout: 10000 })
  if (local) {
    await expect(player).toBeVisible()
    await expect(player).toHaveJSProperty('controls', false)
    await expect(player).toHaveJSProperty('muted', true)
    await expect(player).toHaveJSProperty('paused', false)
  } else {
    await checkEmbed(player, path, true)
    const q = new URL(await player.getAttribute('src')).searchParams
    expect([q.get('start'), q.get('end')]).toEqual(boundaries)
  }
  await page.evaluate(() => {
    const take = window.takes.at(-1)
    const start = take.context.currentTime + 0.04
    take.end = start + take.duration + 0.1
    take.source.start(start)
  })
  await page.waitForFunction(() => {
    const take = window.takes.at(-1)
    return take.track.readyState === 'live' && take.context.currentTime >= take.end
  })
  await press('stop')
  await expect(page.locator('#transcript, [data-act="submit"]')).toHaveCount(0)
  const state = await page.evaluate(async () => {
    const { context, track } = window.takes.at(-1)
    await context.close()
    return track.readyState
  })
  expect(state).toBe('ended')
}

test('two players record first, then hear their performances in order', async ({ page }) => {
  test.setTimeout(150000)
  await oneStage(page, 2)
  await record(page, 'sine')
  await expect(action(page, 'record')).toBeVisible(modelWait)
  expect(await page.evaluate(() => window.replays.length)).toBe(0)
  await record(page, 'reference')

  await expect(page.locator('.score')).toHaveText(/^(?:\d|1\d)점$/, modelWait)
  await action(page, 'next').click()
  await checkMatch(page)
  expect(await page.evaluate(() => new Set(window.replays).size)).toBe(2)
  await action(page, 'next').click()
  await expect(page.locator('#results li')).toHaveCount(2)
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('Japanese playback and recording are aligned and the model scores the Japanese reference', async ({
    page,
  }) => {
    test.setTimeout(90000)
    await action(page, 'library').tap()
    await page.locator('[data-clip="anime-07"] .quote').tap()
    await action(page, 'rounds', 1).tap()
    await action(page, 'begin').tap()
    await expect(page.locator('.watch .target[lang=ja]')).toContainText('最強')
    await expect(page.locator('.watch .reading')).toContainText('사이쿄오')
    await expect(page.locator('.watch')).toHaveAttribute('data-reference', /anime-07.m4a/)
    await record(page, 'reference', { touch: true })
    await checkMatch(page)
  })

  test('a silent take completes automatically and earns zero points', async ({ page }) => {
    await oneStage(page, 1)
    await record(page, 'silence', { touch: true })
    await expect(page.locator('.score')).toHaveText('0점', { timeout: 10000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await action(page, 'next').tap()
    await expect(page.locator('#results strong')).toHaveText('0점')
  })
})

test('selecting one local clip starts a single stage and keeps the muted video on screen', async ({
  page,
}) => {
  test.setTimeout(100000)
  await action(page, 'start').click()
  await expect(page.locator('input[type="file"]:visible')).toHaveCount(0)
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), action(page, 'local').click()])
  await chooser.setFiles('art/practice/archive/anime-01.mp4')
  await record(page, 'reference', { local: true })
  await checkMatch(page)
  await action(page, 'next').click()
  await expect(page.locator('#results li')).toHaveCount(1)
})

test('five distinct stages close their curtains and add to the final total', async ({ page }) => {
  test.setTimeout(240000)
  await action(page, 'help').click()
  await page.getByText('알겠어요').click()
  await action(page, 'start').click()
  await action(page, 'rounds', 5).click()
  await action(page, 'animal', 2).click()
  await action(page, 'color', 1).click()
  await page.locator('#playerName').fill('초롱이')
  await action(page, 'begin').click()
  const seen = new Set()
  let total = 0
  for (let i = 0; i < 5; i++) {
    const title = (await page.locator('.watch h2').innerText()).trim()
    expect(title).toBeTruthy()
    seen.add(title)
    await expect(page.locator('.watch .player')).toContainText('초롱이')
    await record(page, 'reference')
    await checkMatch(page)
    await expect(page.locator('.performance .slime')).toHaveAttribute('alt', '공룡 슬라임')
    total += parseInt(await page.locator('.score').innerText(), 10)
    await action(page, 'next').click()
    await expect(page.locator('.stage-fx-velvet')).toHaveCount(2)
  }
  expect(seen.size).toBe(5)
  await expect(page.locator('#results strong')).toHaveText(total + '점')
  await action(page, 'again').click()
  await expect(page.locator('#playerName')).toHaveValue('초롱이')
})

test('a phone can play and dub a native movie excerpt with the actual model', async ({ page }) => {
  test.setTimeout(85000)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/#dub')
  await expect(page.locator('.video iframe,.video button')).toHaveCount(0)
  await expect(page.locator('.video video')).toHaveAttribute('src', /films\/open-/)
  await record(page, 'reference', { local: true })
  await checkMatch(page)
})
