import { expect, test } from '@playwright/test'
import { clips, films } from '../src/clips.js'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

test.beforeEach(async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Video</title>' }),
  )
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  )
})

const act = (page, name) => page.locator('[data-act="' + name + '"]').first()

test('the library can preview all 90 declared links without mounting 90 players', async ({ page }) => {
  test.setTimeout(90000)
  await page.goto('/?library=anime')
  for (const genre of [1, 2, 3]) {
    await page.locator('.shelf [data-act="library"][data-i="' + genre + '"]').click()
    await expect(page.locator('.catalog li')).toHaveCount(30)
    const observed = await page.evaluate(() => {
      const result = []
      const ids = Array.from(document.querySelectorAll('.catalog li'), (row) => row.dataset.clip)
      for (const id of ids) {
        document.querySelector('[data-id="' + id + '"][data-act=preview]').click()
        const frames = document.querySelectorAll('iframe')
        const url = new URL(frames[0].src)
        result.push([
          frames.length,
          url.pathname,
          url.searchParams.get('controls'),
          url.searchParams.get('start'),
          url.searchParams.get('end'),
        ])
        document.querySelector('[data-act=list]').click()
      }
      return result
    })
    expect(observed).toEqual(
      clips
        .filter((c) => c.genre === genre)
        .map(({ excerpt: e }) => [1, '/embed/' + e.id, '0', String(e.start), String(e.end)]),
    )
  }
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('switch to a backup video on a player error, keep it when recording a game', async ({ page }) => {
  const c = clips.find((c) => c.id === 'movie-02')
  await page.addInitScript(() => {
    window.YT = {
      Player: class {
        constructor(element, { events }) {
          this.frame = element
          window.deny = () => events.onError({ data: 150 })
        }
        destroy() {
          this.frame.remove()
        }
      },
    }
  })
  await page.goto('/?clip=' + c.id)
  await page.waitForFunction(() => typeof window.deny === 'function')
  await page.evaluate(() => window.deny())
  const alt = c.excerpt.alternates[0]
  await expect(page.locator('.shelf iframe')).toHaveAttribute('src', new RegExp('/embed/' + alt.id))
  await expect(page.locator('.credits a')).toContainText(alt.channel)
  await act(page, 'pick').click()
  await act(page, 'begin').click()
  await expect(page.locator('.watch iframe')).toHaveAttribute('src', new RegExp('/embed/' + alt.id))
  await expect(page.locator('iframe')).toHaveCount(1)
})

test('downloads all five credited native films and plays a selected one', async ({ page }) => {
  await page.goto('/?library=films')
  await expect(page.locator('.catalog li')).toHaveCount(5)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('a[download="open-movies.zip"]').click(),
  ])
  const zip = unzipSync(readFileSync(await download.path()))
  expect(zip['CREDITS.md']).toBeTruthy()
  for (const f of films)
    expect(Buffer.from(zip[f.id + '.mp4']).equals(readFileSync('public/' + f.file))).toBe(true)
  await page.locator('.shelf input').fill('Sintel')
  await expect(page.locator('.catalog li')).toHaveCount(1)
  await act(page, 'preview').click()
  await act(page, 'playVideo').click()
  await expect(page.locator('.shelf video')).toHaveJSProperty('paused', false)
  await act(page, 'pick').click()
  await act(page, 'begin').click()
  await expect(page.locator('.watch video')).toHaveAttribute('src', /open-02.mp4/)
  await expect(page.locator('video')).toHaveCount(1)
})

test('load an authorized MP4 by manifest, play only the chosen range and restore the catalog', async ({
  page,
}) => {
  const url = 'https://media.example.org/licensed.mp4'
  await page.route(url, (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'video/mp4',
      body: readFileSync('public/films/open-01.mp4'),
    }),
  )
  await page.goto('/?library=anime')
  await act(page, 'manage').click()
  await page
    .locator('.shelf input[type=file]')
    .setInputFiles({
      name: 'clips.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([{ id: 'anime-01', source: url, start: 0.4, end: 1.8 }])),
    })
  await expect(page.locator('[data-clip="anime-01"]')).toContainText('가져온 영상')
  await act(page, 'preview').click()
  const video = page.locator('.shelf video')
  await act(page, 'playVideo').click()
  await expect(video).toHaveJSProperty('paused', false)
  await expect(video).toHaveJSProperty('paused', true)
  const end = await video.evaluate((v) => v.currentTime)
  expect(end).toBeGreaterThan(1.55)
  expect(end).toBeLessThan(2.1)
  await act(page, 'list').click()
  await act(page, 'manage').click()
  await act(page, 'clearVideos').click()
  await act(page, 'list').click()
  await expect(page.locator('[data-clip="anime-01"]')).not.toContainText('가져온 영상')
})
