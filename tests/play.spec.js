import { expect, test } from '@playwright/test'

const action = (page, name, i) =>
  page.locator(`[data-act="${name}"]${i === undefined ? '' : '[data-i="' + i + '"]'}`)

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return
    // Use the browser's real audio recorder, decoder and player. Only the
    // microphone input and the speech service are replaced for this test.
    window.takes = []
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      await context.resume()
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      gain.gain.value = window.line ? 0.2 : 0
      const destination = context.createMediaStreamDestination()
      oscillator.connect(gain).connect(destination)
      oscillator.start()
      const track = destination.stream.getAudioTracks()[0]
      window.takes.push({ context, track })
      return destination.stream
    }
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() {
        this.transcript = window.line
        window.takes.at(-1).lang = this.lang
      }
      stop() {
        const result = [{ transcript: this.transcript, confidence: 0.98 }]
        result.isFinal = true
        if (this.transcript) this.onresult({ results: [result], resultIndex: 0 })
        this.onend()
      }
      abort() {
        this.onend()
      }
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

async function oneStage(page, players) {
  await action(page, 'start').click()
  if (players === 2) await action(page, 'count', 2).click()
  await action(page, 'rounds', 1).click()
  await action(page, 'begin').click()
  const target = await page.locator('.target').innerText()
  expect(target).toMatch(/[가-힣]/)
  await action(page, 'ready').click()
  return target
}

async function record(page, transcript, touch = false) {
  const press = (name) => (touch ? action(page, name).tap() : action(page, name).click())
  await page.evaluate((line) => {
    window.line = line
  }, transcript)
  await expect(action(page, 'type')).toHaveCount(0)
  await press('record')
  await expect(action(page, 'stop')).toBeVisible()
  await page.waitForFunction(() => {
    const take = window.takes.at(-1)
    return take?.track.readyState === 'live' && take.context.currentTime >= 1
  })
  await press('stop')
  await expect(page.locator('#transcript, [data-act="submit"]')).toHaveCount(0)
  const last = await page.evaluate(async () => {
    const { context, track, lang } = window.takes.at(-1)
    await context.close()
    return { state: track.readyState, lang }
  })
  expect(last).toEqual({ state: 'ended', lang: 'ko-KR' })
}

test('two players record first, then hear their performances in order', async ({ page }) => {
  const target = await oneStage(page, 2)
  // Pick an unrelated Korean syllable with no shared consonants or vowels.
  const letters = new Set(target.normalize('NFD'))
  const miss = ['뼈', '꿩', '찌', '떼', '쀍'].find((word) =>
    [...word.normalize('NFD')].every((letter) => !letters.has(letter)),
  )
  await record(page, miss ?? '쀍')
  await expect(action(page, 'record')).toBeVisible()
  expect(await page.evaluate(() => window.replays.length)).toBe(0)
  await record(page, target)

  await expect(page.locator('.score')).toHaveText(/^(?:\d|1\d)점$/, { timeout: 10000 })
  await action(page, 'next').click()
  // The correct words still incur a penalty for synthetic audio and tempo.
  await expect(page.locator('.score')).toHaveText(/^(?:[7-9]\d|100)점$/, { timeout: 10000 })
  expect(await page.evaluate(() => new Set(window.replays).size)).toBe(2)
  await action(page, 'next').click()
  await expect(page.locator('#results li')).toHaveCount(2)
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('a silent take completes automatically and earns zero points', async ({ page }) => {
    await oneStage(page, 1)
    await record(page, '', true)
    await expect(page.locator('.score')).toHaveText('0점', { timeout: 10000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await action(page, 'next').tap()
    await expect(page.locator('#results strong')).toHaveText('0점')
  })
})

test('five distinct stages close their curtains and add to the final total', async ({ page }) => {
  test.setTimeout(75000)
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
    const target = await page.locator('.watch .target').innerText()
    expect(target).toMatch(/[가-힣]/)
    await action(page, 'ready').click()
    await expect(page.locator('.record h2')).toContainText('초롱이')
    await expect(page.locator('.solo .slime')).toHaveAttribute('alt', '공룡 슬라임')
    await record(page, target)
    await expect(page.locator('.score')).toHaveText(/^(?:[7-9]\d|100)점$/, { timeout: 10000 })
    total += parseInt(await page.locator('.score').innerText(), 10)
    await action(page, 'next').click()
    await expect(page.locator('.stage-fx-velvet')).toHaveCount(2)
  }
  expect(seen.size).toBe(5)
  await expect(page.locator('#results strong')).toHaveText(total + '점')
  await action(page, 'again').click()
  await expect(page.locator('#playerName')).toHaveValue('초롱이')
})
