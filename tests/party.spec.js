import { expect, test } from '@playwright/test'

const act = (page, action) => page.locator(`[data-act="${action}"]`)
const connected = { timeout: 20000 }
const speakers = ['초록고양이', '분홍공룡']
const tones = [330, 660]

async function installMicrophone(page, frequency) {
  // Keep room traffic, recording, scoring and replay real. A different tone on
  // each device makes swapped or local-only recordings audible to this test.
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  )
  await page.route('https://www.youtube-nocookie.com/embed/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Scene</title>' }),
  )
  await page.addInitScript((hz) => {
    if (window.top !== window) return
    const log = (window.partyAudio = { starts: [], tones: [] })
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      await context.resume()
      const streamNode = context.createMediaStreamDestination()
      const tone = context.createOscillator()
      const gain = context.createGain()
      gain.gain.value = 0.2
      tone.frequency.value = hz
      tone.connect(gain).connect(streamNode)
      tone.start()
      log.track = streamNode.stream.getAudioTracks()[0]
      return streamNode.stream
    }

    const startRecorder = MediaRecorder.prototype.start
    MediaRecorder.prototype.start = function (...args) {
      const result = startRecorder.apply(this, args)
      log.starts.push(Date.now())
      return result
    }
    const startSound = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result = startSound.apply(this, args)
      // Exclude brief game effects and the encoder's leading/trailing padding.
      if (this.buffer?.duration > 0.4) {
        const samples = this.buffer.getChannelData(0)
        const from = Math.floor(samples.length * 0.25)
        const end = Math.floor(samples.length * 0.75)
        let crossings = 0
        let positive = false
        for (let i = from; i < end; i++) {
          if (samples[i] < -0.02) positive = false
          if (!positive && samples[i] > 0.02) {
            positive = true
            crossings++
          }
        }
        log.tones.push(Math.round((crossings * this.buffer.sampleRate) / (end - from)))
      }
      return result
    }
  }, frequency)
}

async function createRoom(host) {
  await host.goto('/')
  await act(host, 'online').click()
  await host.locator('#roomName').fill(speakers[0])
  await host.locator('[data-choice="rounds"][data-value="1"]').click()
  await act(host, 'room-create').click()
  const ticket = host.locator('[data-invite-code]')
  await expect(ticket).toHaveText(/^[A-Z0-9]{6}$/, connected)
  await expect(act(host, 'room-start')).toBeDisabled()
  const code = await ticket.innerText()
  const link = await host.locator('[data-invite-link]').inputValue()
  expect(new URL(link).origin).toBe(new URL(host.url()).origin)
  expect(new URL(link).hash).toBe('#room=' + code)
  return { code, link }
}

async function joinRoom(host, guest, code) {
  await expect(guest.locator('#roomCode')).toHaveValue(code)
  await guest.locator('#roomName').fill(speakers[1])
  await act(guest, 'room-join').tap()
  await expect(guest.locator('[data-invite-code]')).toHaveText(code, connected)
  await expect(act(host, 'room-start')).toBeEnabled(connected)
  for (const page of [host, guest]) {
    await expect(page.locator('.party-roster bdi')).toHaveText(speakers)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  }
  await expect(act(guest, 'room-start')).not.toBeVisible()
}

const party = test.extend({
  guest: async ({ browser, baseURL }, use) => {
    // A separate browser context cannot rely on the host's cookie or storage.
    const phone = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    })
    try {
      await use(await phone.newPage())
    } finally {
      await phone.close()
    }
  },
})

party('a second device can join by typing a code and leave the lobby', async ({ page: host, guest }) => {
  party.setTimeout(60000)
  const { code } = await createRoom(host)
  await guest.goto('/')
  await act(guest, 'online').tap()
  await guest.locator('[data-mode="join"]').tap()
  await expect(act(guest, 'room-join')).toBeDisabled()
  await guest.locator('#roomCode').fill(code.toLowerCase())
  await joinRoom(host, guest, code)
  await act(guest, 'room-exit').tap()
  await expect(act(host, 'room-start')).toBeDisabled(connected)
  await act(host, 'room-exit').click()
})

party(
  'invite link starts simultaneous takes and reviews them in join order on both devices',
  async ({ page: host, guest }) => {
    party.setTimeout(150000)
    const devices = [host, guest]
    await Promise.all(devices.map((page, i) => installMicrophone(page, tones[i])))
    const { code, link } = await createRoom(host)
    await guest.goto(link)
    await joinRoom(host, guest, code)
    await act(host, 'room-start').click()
    for (const page of devices) await expect(act(page, 'room-ready')).toBeVisible(connected)
    await act(host, 'room-ready').click()
    await host.waitForFunction(() => window.partyAudio.track?.readyState === 'live')
    expect(await host.evaluate(() => window.partyAudio.starts)).toEqual([])
    await act(guest, 'room-ready').tap()
    await Promise.all(devices.map((page) => expect(act(page, 'room-stop')).toBeVisible(connected)))
    const starts = await Promise.all(devices.map((page) => page.evaluate(() => window.partyAudio.starts)))
    for (const times of starts) expect(times).toHaveLength(1)
    expect(Math.abs(starts[0][0] - starts[1][0])).toBeLessThan(1500)

    // Finish in reverse order. The first submission must not advance the stage.
    await guest.waitForFunction(() => Date.now() - window.partyAudio.starts[0] >= 1100)
    await act(guest, 'room-stop').tap()
    await guest.waitForFunction(() => window.partyAudio.track.readyState === 'ended')
    await expect(act(host, 'room-stop')).toBeVisible()
    for (const page of devices) await expect(page.locator('.performance')).not.toBeVisible()
    await act(host, 'room-stop').click()
    await host.waitForFunction(() => window.partyAudio.track.readyState === 'ended')

    for (const [index, speaker] of speakers.entries()) {
      const scores = await Promise.all(
        devices.map(async (page) => {
          await expect(page.locator('.performance .performer h2')).toContainText(speaker, { timeout: 50000 })
          const score = page.locator('.performance .score')
          await expect(score).toHaveText(/^([0-9]{1,2}|100)점$/, connected)
          const heard = await page.evaluate(() => window.partyAudio.tones)
          expect(heard).toHaveLength(index + 1)
          expect(Math.abs(heard[index] - tones[index])).toBeLessThan(30)
          return score.innerText()
        }),
      )
      expect(scores[0]).toBe(scores[1])
      await expect(act(guest, 'room-next')).not.toBeVisible()
      await act(host, 'room-next').click()
    }
    for (const page of devices) {
      await expect(page.locator('#results li')).toHaveCount(2, connected)
      for (const speaker of speakers) await expect(page.locator('#results')).toContainText(speaker)
    }
    await act(guest, 'room-exit').tap()
    await act(host, 'room-exit').click()
  },
)
