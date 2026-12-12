import { test, expect } from '@playwright/test'

const action = (page, name) => page.locator(`[data-act="${name}"]`)

test('permission denial offers a mic retry and a way back to the lobby', async ({ page }) => {
  await page.addInitScript(() => {
    if (window === window.top)
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException('Denied', 'NotAllowedError')
      }
  })
  await page.goto('/')
  for (const name of ['start', 'films', 'record']) await action(page, name).click()
  await expect(page.locator('.error')).toContainText('마이크')
  await expect(action(page, 'record')).toBeEnabled()
  await expect(page.locator('[data-act="type"], #transcript')).toHaveCount(0)
  await action(page, 'quit').click()
  await action(page, 'home').click()
  await expect(page.locator('.lobby')).toBeVisible()
})

test('the original scene replays with audio and is visible alongside the mic', async ({ page }) => {
  await page.goto('/')
  await action(page, 'start').click()
  await action(page, 'films').click()
  await expect(page.locator('.watch .line small')).toContainText(/[가-힣]/)
  const video = page.locator('.watch video')
  await expect(video).toHaveJSProperty('controls', false)
  const play = action(page, 'playVideo')
  await expect(play).toContainText('재생')
  await play.click()
  await expect(play).toContainText('다시 듣기')
  await expect.poll(() => video.evaluate((node) => node.currentTime)).toBeGreaterThan(0.4)
  await video.evaluate((node) => {
    node.addEventListener(
      'seeking',
      () => {
        window.replayTime = node.currentTime
      },
      { once: true },
    )
  })
  await play.click()
  await expect.poll(() => page.evaluate(() => window.replayTime)).toBeLessThan(0.3)
  await expect(page.locator('video')).toHaveCount(1)
  await expect(action(page, 'record')).toBeEnabled()
})

test('library opens a chosen work first, with no embedded controls or text response', async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ body: '<html></html>' }))
  await page.route('https://www.youtube.com/iframe_api', (route) => route.abort())
  await page.goto('/')
  await action(page, 'library').click()
  for (const genre of [1, 2, 3]) {
    await page.locator(`.shelf [data-i="${genre}"][data-act=library]`).click()
    await expect(page.locator('.catalog li')).toHaveCount(30)
    const videos = page.locator('.catalog li:has(.matched)')
    expect(await videos.count()).toBeGreaterThanOrEqual(5)
    await expect(videos.locator('a[href*="youtube.com"]')).toHaveCount(await videos.count())
  }
  await page.locator('.quote').first().click()
  await action(page, 'begin').click()
  await expect(page.locator('.watch h2')).toHaveText('극한직업')
  await expect(page.locator('.watch iframe')).toHaveCount(0)
  await expect(page.locator('.credits')).not.toContainText('<svg')
  await expect(page.locator('.credits a svg')).toHaveCount(1)
  await action(page, 'playVideo').click()
  await expect(page.locator('.watch iframe')).toHaveAttribute('src', /controls=0/)
  await expect(page.locator('video[controls],.video button')).toHaveCount(0)
  await expect(page.locator('input,textarea')).toHaveCount(0)
})
