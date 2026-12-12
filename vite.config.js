import { mediaPackPlugin } from './art/media-pack.mjs'
import { partyDevPlugin } from './art/party-dev.mjs'
import { defineConfig } from 'vite'

// A single explicit hostname can be supplied by a cloud development environment.
export default defineConfig({
  plugins: [partyDevPlugin(), mediaPackPlugin()],
  server: { allowedHosts: process.env.GAME_PREVIEW_HOST ? [process.env.GAME_PREVIEW_HOST] : [] },
})
