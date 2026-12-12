import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { basename } from 'node:path'
import { frontend, trim } from '../src/scoring/frontend.js'

const [manifest, out] = process.argv.slice(2)
const rows = JSON.parse(readFileSync(manifest))
const records = []
mkdirSync(out, { recursive: true })
for (const { group, file, split } of rows) {
  const stem = basename(file, '.wav')
  const path = out + '/' + stem + '.mel'
  const wav = readFileSync(file)
  const offset = wav.indexOf('data') + 8
  if (
    offset !== 44 ||
    wav.readUInt32LE(24) !== 16000 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.readUInt16LE(22) !== 1
  )
    throw Error('Use mono 16k PCM16')
  const pcm = Float32Array.from(
    new Int16Array(wav.buffer, wav.byteOffset + offset, (wav.length - offset) / 2),
    (x) => x / 32768,
  )
  const speech = trim(pcm, Infinity)
  if (!speech.length) continue
  // Use matched fractions of each prompt, rather than fixed timestamps that
  // would give fast and slow speakers different lines. Model short game takes.
  const frac = [0.13, 0.21, 0.3, 0.41][group % 4]
  const segment = speech.subarray(0, Math.min(160000, Math.floor(speech.length * frac)))
  if (segment.length < 5600) continue
  if (!existsSync(path)) {
    const { mel, energy } = frontend(segment)
    const data = new Float32Array(1 + mel.length + energy.length)
    data[0] = energy.length
    data.set(energy, 1)
    data.set(mel, 1 + energy.length)
    writeFileSync(path, data)
  }
  records.push({ stem, group, split })
}
writeFileSync(out + '/recordings.json', JSON.stringify(records))
console.log(records.length, 'input recordings')
