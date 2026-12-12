import { test, expect } from '@playwright/test'
import { clips } from '../src/clips.js'

test('five different stages, five reaction bands, curtains and final total', async ({ page }) => {
  test.setTimeout(50000)
  await page.route(/youtube/, (route) => route.abort())
  await page.goto('/')
  const act = (name, i) =>
    page.locator(`[data-act="${name}"]${i === undefined ? '' : '[data-i="' + i + '"]'}`)
  await act('help').click()
  await page.getByText('알겠어요').click()
  await act('start').click()
  await act('rounds', 5).click()
  await act('animal', 2).click()
  await act('color', 1).click()
  await page.locator('#playerName').fill('초롱이')
  await act('begin').click()
  const seen = new Set()
  let total = 0
  for (let i = 0; i < 5; i++) {
    const target = await page.locator('.target').textContent()
    const clip = clips.find((c) => c.line === target)
    expect(clip).toBeTruthy()
    seen.add(clip.title)
    await act('ready').click()
    await expect(page.locator('.record h2')).toContainText('초롱이')
    await expect(page.locator('.solo .slime')).toHaveAttribute('alt', '공룡 슬라임')
    await act('type').click()
    const letters = target.replace(/[^a-z]/gi, '')
    await page.locator('#transcript').fill(letters.slice(0, Math.round(letters.length * (0.1 + i * 0.2))))
    await act('submit').click()
    const score = parseInt(await page.locator('.score').innerText())
    expect(Math.floor(score / 20)).toBe(i)
    total += score
    await expect(page.locator('.stage-fx i').first()).toBeAttached()
    await act('next').click()
    await expect(page.locator('.stage-fx-velvet')).toHaveCount(2)
  }
  expect(seen.size).toBe(5)
  await expect(page.locator('#results strong')).toHaveText(total + '점')
  await act('again').click()
  await expect(page.locator('#playerName')).toHaveValue('초롱이')
})

test('permission denial, text recovery, quit and return to lobby', async ({ page }) => {
  await page.route(/youtube/, (route) => route.abort())
  await page.addInitScript(() => {
    if (window === window.top)
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException('Denied', 'NotAllowedError')
      }
  })
  await page.goto('/')
  const click = (act) => page.locator('[data-act="' + act + '"]').click()
  for (const action of ['start', 'begin', 'ready', 'record']) await click(action)
  await expect(page.locator('.error')).toContainText('마이크')
  await click('type')
  await expect(page.locator('#transcript')).toBeVisible()
  await click('quit')
  await click('home')
  await expect(page.locator('.lobby')).toBeVisible()
})

test('YouTube fallback keeps the correct source and excerpt boundaries', async ({ page }) => {
  await page.route(/youtube/, (route) => route.abort())
  await page.goto('/')
  await page.locator('[data-act="start"]').click()
  await page.locator('[data-act="begin"]').click()
  const line = await page.locator('.target').innerText()
  const clip = clips.find((c) => c.line === line)
  await page.locator('[data-act="loadVideo"]').click()
  const frame = new URL(await page.locator('iframe').getAttribute('src'))
  expect(frame.origin).toBe('https://www.youtube-nocookie.com')
  expect(frame.pathname).toBe('/embed/' + clip.videoId)
  expect(frame.searchParams.get('start')).toBe(String(clip.start))
  expect(frame.searchParams.get('end')).toBe(String(clip.end))
  await page.locator('[data-act="ready"]').click()
  await expect(page.locator('iframe')).toHaveCount(0)
})
