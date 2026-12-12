import { readFileSync, writeFileSync } from 'node:fs'
import { representation, align } from '../src/scoring/alignment.js'

const folder = process.argv[2]
const rows = JSON.parse(readFileSync(folder + '/recordings.json'))
const pairs = []
for (const split of ['train', 'validation', 'test']) {
  const items = rows
    .filter((r) => r.split === split)
    .map((row) => {
      const bytes = readFileSync(folder + '/' + row.stem + '.vec')
      const v = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
      const n = v[0]
      return {
        ...row,
        rep: representation(v.subarray(1, 1 + n), v.subarray(n + 1), v.subarray(n + 1 + n * 384)),
      }
    })
  const used = new Set()
  const key = (a, b) => [a.stem, b.stem].sort().join('/')
  for (let i = 0; i < items.length; i++) {
    const a = items[i]
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]
      if (a.group !== b.group) continue
      const negative = items
        .filter((r) => r.group !== a.group && !used.has(key(a, r)))
        .reduce((best, r) =>
          Math.abs(r.rep.frames - b.rep.frames) < Math.abs(best.rep.frames - b.rep.frames) ? r : best,
        )
      used.add(key(a, negative))
      pairs.push({ split, y: 1, ...align(a.rep, b.rep) }, { split, y: 0, ...align(a.rep, negative.rep) })
    }
  }
  console.log(split, used.size, 'positive and', used.size, 'negative pairs')
}
writeFileSync(folder + '/pairs.json', JSON.stringify(pairs))
