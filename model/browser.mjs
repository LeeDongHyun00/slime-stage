// Smoke-test the *built* WebAssembly model in Chromium without cloud speech APIs.
// Only the game's published audio is used, never microphone/user data.
import { chromium } from '@playwright/test'
import { readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { clips, films } from '../src/clips.js'
import { trim } from '../src/scoring/frontend.js'
import assert from 'node:assert/strict'

const workerURL = readdirSync('dist/assets').find((s) => s.startsWith('recognition.worker-'))
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
try {
  const page = await browser.newPage()
  await page.goto(process.env.GAME_TEST_URL || 'http://localhost:3100/')
  await page.evaluate((name) => {
    window.model = new Worker('./assets/' + name, { type: 'module' })
  }, workerURL)
  const run = async (kind, samples) =>
    page.evaluate(
      ([key, encoded]) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Model timed out')), 30000)
          window.model.onmessage = ({ data }) => {
            clearTimeout(timer)
            if (data.error) reject(Error(data.error))
            else resolve(data)
          }
          const x = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
          window.model.postMessage({
            url: new URL('./models/encoder.onnx', document.baseURI).href,
            [key]: new Float32Array(x.buffer),
          })
        }),
      [kind, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).toString('base64')],
    )
  const same = [],
    other = []
  for (const list of [clips, films]) {
    const tracks = list.map((c) => {
      const file = execFileSync('ffmpeg', [
        '-v',
        'error',
        '-i',
        'public/' + c.file,
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        'f32le',
        'pipe:1',
      ])
      const x = trim(new Float32Array(file.buffer, file.byteOffset, file.byteLength / 4))
      assert.ok(x.length, c.id)
      return x
    })
    for (const x of tracks) {
      const y = tracks
        .filter((t) => t !== x)
        .sort((a, b) => Math.abs(a.length - x.length) - Math.abs(b.length - x.length))[0]
      assert.ok((await run('reference', x)).ready)
      same.push(
        (
          await run(
            'take',
            x.map((v) => v * 0.34),
          )
        ).score,
      )
      other.push((await run('take', y)).score)
    }
  }
  console.log({
    n: same.length,
    minimumSame: Math.min(...same),
    medianOther: other.toSorted((a, b) => a - b)[Math.floor(other.length / 2)],
    wrongAt50: other.filter((s) => s >= 50).length,
    wrongAt80: other.filter((s) => s >= 80).length,
  })
  assert.ok(Math.min(...same) >= 95)
  assert.ok(other.filter((s) => s >= 80).length < other.length * 0.1)
} finally {
  await browser.close()
}
