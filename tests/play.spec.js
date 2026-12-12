import { expect, test } from '@playwright/test'

const action = (page, name) => page.locator(`[data-act="${name}"]`)

async function oneStage(page, players) {
  // The game must remain playable when the external clip is unavailable.
  await page.route(/^https?:\/\/(?:[\w-]+\.)?youtube(?:-nocookie)?\.com\//, (route) => route.abort())
  await page.goto('/')
  await action(page, 'start').click()
  if (players === 2) await page.locator('[data-act="count"][data-i="2"]').click()
  await page.locator('[data-act="rounds"][data-i="1"]').click()
  await action(page, 'begin').click()
  const target = await page.locator('.target').innerText()
  expect(target.trim()).toBeTruthy()
  await action(page, 'ready').click()
  return target
}

test('two players record, transcribe, perform in turn and see the results', async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return
    // Provide real audio to the browser recorder without a physical microphone
    // or an external speech recognition request.
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined
    window.takes = []
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      await context.resume()
      const oscillator = context.createOscillator()
      const destination = context.createMediaStreamDestination()
      oscillator.connect(destination)
      oscillator.start()
      const track = destination.stream.getAudioTracks()[0]
      window.takes.push({ context, track })
      return destination.stream
    }

    // Detached Audio elements don't bubble events to document.
    window.replays = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (...args) {
      const url = this.src
      if (url.startsWith('blob:')) {
        this.addEventListener('playing', () => window.replays.push(url), { once: true })
      }
      return play.apply(this, args)
    }
  })

  const target = await oneStage(page, 2)
  for (const transcript of ['жжж', target]) {
    await action(page, 'record').click()
    await expect(action(page, 'stop')).toBeVisible()
    await expect
      .poll(() =>
        page.evaluate(() => {
          const take = window.takes.at(-1)
          return take?.track.readyState === 'live' ? take.context.currentTime : 0
        }),
      )
      .toBeGreaterThan(0.8)
    await action(page, 'stop').click()
    await page.locator('#transcript').fill(transcript)
    await action(page, 'submit').click()
  }
  expect(await page.evaluate(() => window.takes.map(({ track }) => track.readyState))).toEqual([
    'ended',
    'ended',
  ])

  // A wrong line should earn zero. Matching words earn 85–100 based on timing.
  await expect(page.locator('.score')).toHaveText(/^0\D*$/, { timeout: 10000 })
  await action(page, 'next').click()
  await expect(page.locator('.score')).toHaveText(/^(?:8[5-9]|9\d|100)\D*$/, { timeout: 10000 })
  expect(await page.evaluate(() => new Set(window.replays).size)).toBe(2)
  await action(page, 'next').click()
  await expect(page.locator('#results')).toBeVisible()
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('one player can finish by typing without a mic', async ({ page }) => {
    await page.addInitScript(() => {
      if (window !== window.top) return
      window.micRequested = false
      navigator.mediaDevices.getUserMedia = async () => {
        window.micRequested = true
        throw new DOMException('No microphone', 'NotAllowedError')
      }
    })
    const target = await oneStage(page, 1)
    await action(page, 'type').tap()
    await page.locator('#transcript').fill(target)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await action(page, 'submit').tap()
    await expect(page.locator('.score')).toHaveText(/^100\D*$/, { timeout: 15000 })
    await action(page, 'next').tap()
    await expect(page.locator('#results')).toBeVisible()
    expect(await page.evaluate(() => window.micRequested)).toBe(false)
  })
})
