import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { zipSync, strToU8 } from 'fflate'
import { clips, films, videoKind } from '../src/clips.js'

// Never fetch third-party pages as if they were video files. Only local
// distribution assets with explicit credits go in the open-movie bundle.
export function packages() {
  const archive = {
    'CREDITS.md': readFileSync('public/films/CREDITS.md'),
    'dialogue.json': strToU8(
      JSON.stringify(
        films.map(({ id, title, line, translation, credit, licenseURL }) => ({
          file: id + '.mp4',
          title,
          line,
          translation,
          credit,
          licenseURL,
        })),
        null,
        2,
      ),
    ),
  }
  const entries = [...clips, ...films].map((c) => {
    const item = {
      id: c.id,
      title: c.title,
      line: c.line,
      language: c.lang || 'en',
      reading: c.reading,
      kind: videoKind(c),
    }
    if (c.excerpt) {
      return {
        ...item,
        source: c.video,
        channel: c.excerpt.channel,
        start: c.excerpt.timed ? c.excerpt.start : null,
        end: c.excerpt.timed ? c.excerpt.end : null,
        timed: c.excerpt.timed,
        alternates: c.excerpt.alternates || [],
        download: null,
      }
    }
    const bytes = readFileSync('public/' + c.file)
    if (c.translation) archive[c.id + '.mp4'] = bytes
    return {
      ...item,
      download: c.file,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      license: c.licenseURL,
    }
  })
  return {
    'open-movies.zip': zipSync(archive, { level: 0, mtime: new Date(2025, 0, 1) }),
    'media.json': strToU8(JSON.stringify(entries, null, 2) + '\n'),
  }
}

export function mediaPackPlugin() {
  return {
    name: 'slime-media',
    generateBundle() {
      for (const [fileName, source] of Object.entries(packages())) {
        this.emitFile({ type: 'asset', fileName, source })
      }
    },
    configureServer(server) {
      const bundles = packages()
      server.middlewares.use((req, res, next) => {
        const path = req.url.split('?')[0].slice(1)
        if (!Object.hasOwn(bundles, path)) return next()
        res.setHeader('Content-Type', path.endsWith('.zip') ? 'application/zip' : 'application/json')
        res.end(bundles[path])
      })
    },
  }
}
