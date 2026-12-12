import { randomUUID } from 'node:crypto'

const workerURL = new URL('../worker/index.js', import.meta.url).href
const maxBytes = 1024 * 1024

// In-memory R2 subset for a single local Vite server. The compare and write
// happen without yielding so overlapping submissions cannot overwrite a turn.
export function memoryBucket() {
  const files = new Map()
  const metadata = (key, entry) => ({
    key,
    etag: entry.etag,
    uploaded: new Date(entry.uploaded),
    size: entry.data.size,
  })
  return {
    async get(key) {
      const entry = files.get(key)
      if (!entry) return null
      const { data } = entry
      return {
        ...metadata(key, entry),
        get body() {
          return data.stream()
        },
        text: () => data.text(),
        json: async () => JSON.parse(await data.text()),
        arrayBuffer: () => data.arrayBuffer(),
      }
    },
    async put(key, value, { onlyIf = {} } = {}) {
      const prior = files.get(key)
      const matches = (tag) => prior && (tag === '*' || tag === prior.etag)
      if (onlyIf.etagMatches && !matches(onlyIf.etagMatches)) return null
      if (onlyIf.etagDoesNotMatch && matches(onlyIf.etagDoesNotMatch)) return null
      const entry = { etag: randomUUID(), uploaded: Date.now(), data: new Blob([value]) }
      files.set(key, entry)
      return metadata(key, entry)
    },
    async delete(key) {
      for (const item of Array.isArray(key) ? key : [key]) files.delete(item)
    },
    async list({ prefix = '', limit = 1000 } = {}) {
      const keys = [...files.keys()].filter((key) => key.startsWith(prefix)).sort()
      return {
        objects: keys.slice(0, limit).map((key) => metadata(key, files.get(key))),
        truncated: keys.length > limit,
      }
    },
  }
}

function tooLarge(req, res) {
  req.resume()
  res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify({ error: '녹음 파일이 너무 커요.' }))
}

export function partyDevPlugin(loadWorker = async () => (await import(workerURL)).default) {
  function attach(server) {
    const env = { BUCKET: memoryBucket() }
    const context = {
      waitUntil(task) {
        Promise.resolve(task).catch((error) => console.warn('Room cleanup failed', error))
      },
    }
    server.middlewares.use(async (req, res, next) => {
      if (!/^\/api\/room(?:[/?]|$)/.test(req.url)) return next()
      try {
        if (Number(req.headers['content-length']) > maxBytes) return tooLarge(req, res)
        const chunks = []
        let size = 0
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length
          if (size > maxBytes) return tooLarge(req, res)
          chunks.push(chunk)
        }
        const protocol =
          req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
        const request = new Request(protocol + '://' + req.headers.host + req.url, {
          method: req.method,
          headers: req.headers,
          body: size && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks, size) : null,
        })
        const worker = await loadWorker()
        const response = await worker.fetch(request, env, context)
        const bytes = Buffer.from(await response.arrayBuffer())
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(bytes)
      } catch (error) {
        next(error)
      }
    })
  }
  return { name: 'slime-party-dev', configureServer: attach, configurePreviewServer: attach }
}
