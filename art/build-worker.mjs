// Build a single Cloudflare Worker module without bundling any voice/model files.
// Run after "npm run build". Web assets live in dist/client on the hosted site.
import { build } from 'vite'
import { readFile } from 'node:fs/promises'
const home = await readFile('dist/index.html', 'utf8')
await build({
  configFile: false,
  publicDir: false,
  define: { __STAGE_HTML__: JSON.stringify(home) },
  build: {
    target: 'es2022',
    outDir: 'dist-worker',
    lib: { entry: 'worker/index.js', formats: ['es'], fileName: () => 'index.js' },
    minify: false,
  },
})
