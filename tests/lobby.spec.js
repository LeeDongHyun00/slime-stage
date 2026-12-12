import { expect, test } from '@playwright/test'

async function positions(page) {
  return page
    .locator('.lobby h1, .tagline, .actor .slime, .start')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
}

for (const [width, height] of [
  [1366, 768],
  [320, 480],
  [568, 280],
]) {
  const mobile = width < 600
  test.describe(`lobby at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })

    test('keeps the stage still through pointer, touch and scroll input', async ({ page }) => {
      await page.goto('/')
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(Array.from(document.images, (img) => img.decode()))
      })
      const before = await positions(page)
      const [title, tagline, dog, cat, dino, start] = before
      for (const box of [title, tagline, cat, start]) {
        expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1)
        expect(box.x).toBeGreaterThanOrEqual(0)
      }
      for (const actor of [dog, cat, dino]) {
        expect(actor.top).toBeGreaterThanOrEqual(tagline.bottom)
        expect(actor.bottom).toBeLessThan(start.top)
      }
      expect(start.bottom).toBeLessThan(height)
      const center = page.locator('.a0 .slime')
      if (mobile) {
        await center.tap()
        const client = await page.context().newCDPSession(page)
        for (const y of [0.7, 0.5, 0.3, 0.1, 0]) {
          await client.send('Input.dispatchTouchEvent', {
            type: y === 0.7 ? 'touchStart' : y ? 'touchMove' : 'touchEnd',
            touchPoints: y ? [{ x: width / 2, y: height * y }] : [],
          })
        }
      } else {
        await center.hover()
        await center.click()
      }
      await page.mouse.wheel(0, 660)
      await page.keyboard.press('PageDown')
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      expect(await positions(page)).toEqual(before)
      expect(await page.locator('.cast').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(
        0,
      )
      expect(await page.evaluate(() => [scrollX, scrollY, document.documentElement.scrollHeight])).toEqual([
        0,
        0,
        height,
      ])
      await page.locator('[data-act="help"]').click()
      await page.getByText('알겠어요').click()
      await expect(page.locator('[data-act="online"]')).toBeVisible()
      await page.locator('[data-act="start"]').click()
      await expect(page.locator('.game')).toBeVisible()
    })
  })
}
