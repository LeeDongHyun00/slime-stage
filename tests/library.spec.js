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

test('all 90 entries preview only aligned scenes, without idle embeds or SVG source text', async ({
  page,
}) => {
  test.setTimeout(90000)
  await page.goto('/?library=anime')
  for (const genre of [1, 2, 3]) {
    await page.locator('.shelf [data-act="library"][data-i="' + genre + '"]').click()
    await expect(page.locator('.catalog li')).toHaveCount(30)
    const observed = await page.evaluate(() => {
      const result = {}
      const ids = Array.from(document.querySelectorAll('.catalog li'), (row) => row.dataset.clip)
      for (const id of ids) {
        document.querySelector('[data-id="' + id + '"][data-act=preview]').click()
        const panel = document.querySelector('.shelf')
        const text = panel.innerText
        if (panel.querySelector('iframe') || /<svg|<path|xmlns=/.test(text))
          throw Error('unexpected markup ' + id)
        const target = panel.querySelector('.target')
        const row = [target.lang, target.textContent, panel.querySelector('.reading')?.textContent || null]
        panel.querySelector('[data-act=playVideo]').click()
        const frame = panel.querySelector('iframe')
        if (frame) {
          const url = new URL(frame.src)
          row.push(url.pathname, ...['controls', 'start', 'end'].map((k) => url.searchParams.get(k)))
        }
        result[id] = row
        panel.querySelector('[data-act=list]').click()
      }
      return result
    })
    for (const c of clips.filter((c) => c.genre === genre)) {
      const e = c.excerpt
      expect(observed[c.id]).toEqual([
        c.lang,
        c.line,
        c.reading || null,
        ...(e?.timed ? ['/embed/' + e.id, '0', String(e.start), String(e.end)] : []),
      ])
    }
  }
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('Japanese source, pronunciation, search and replay use the same verified cue', async ({ page }) => {
  const c = clips.find((c) => c.id === 'anime-01')
  await page.addInitScript(() => {
    window.YT = {
      Player: class {
        constructor(el, { events }) {
          window.emit = (data) => events.onStateChange({ data, target: this })
          this.getCurrentTime = () => window.position
          this.seekTo = (t) => {
            window.position = t
          }
          this.unMute = () => {}
          this.loadVideoById = (args) => {
            window.replayArgs = args
          }
          events.onReady({ target: this })
        }
        destroy() {}
      },
    }
  })
  await page.goto('/?library=anime')
  for (const q of ['해적왕', '海賊王', '카이조쿠']) {
    await page.locator('.shelf input').fill(q)
    await expect(page.locator('.catalog li')).toHaveCount(1)
    await expect(page.locator('.quote .reading')).toHaveText(c.reading)
    await expect(page.locator('.quote')).not.toContainText(c.searchLine)
  }
  await act(page, 'preview').click()
  await act(page, 'pick').click()
  await act(page, 'begin').click()
  await expect(page.locator('.watch .target[lang=ja]')).toHaveText(c.line)
  await expect(page.locator('.watch .reading')).toHaveText(c.reading)
  await expect(page.locator('.watch .line')).not.toContainText(c.searchLine)
  await expect(page.locator('.watch .credits a svg')).toHaveCount(1)
  await expect(page.locator('.watch .credits')).not.toContainText('<svg')
  await act(page, 'playVideo').click()
  await page.waitForFunction(() => typeof window.emit === 'function')
  await page.evaluate(() => {
    window.position = 298
    window.emit(1)
  })
  expect(await page.evaluate(() => window.position)).toBe(302)
  await act(page, 'playVideo').click()
  expect(await page.evaluate(() => window.replayArgs)).toEqual({
    videoId: c.excerpt.id,
    startSeconds: 302,
    endSeconds: 309,
  })
  await page.evaluate(() => {
    window.position = 309
  })
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.locator('.slate')).toBeVisible()
  await act(page, 'playVideo').click()
  await expect(page.locator('iframe')).toHaveCount(1)
  await page.evaluate(() => window.emit(0))
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('embed errors do not replace Japanese scenes with an unrelated trailer', async ({ page }) => {
  await page.addInitScript(() => {
    window.YT = {
      Player: class {
        constructor(element, { events }) {
          window.deny = () => events.onError({ data: 150 })
        }
        destroy() {}
      },
    }
  })
  await page.goto('/?clip=anime-07')
  await act(page, 'playVideo').click()
  await page.waitForFunction(() => typeof window.deny === 'function')
  await page.evaluate(() => window.deny())
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.locator('.video-note')).toContainText('발음 예시')
  await act(page, 'playVideo').click()
  await expect(page.locator('.slate.speaking')).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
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
  await page.locator('.shelf input[type=file]').setInputFiles({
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
