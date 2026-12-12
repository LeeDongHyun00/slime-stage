import { defineConfig } from 'vite'

// A single explicit hostname can be supplied by a cloud development environment.
export default defineConfig({
  server: { allowedHosts: process.env.GAME_PREVIEW_HOST ? [process.env.GAME_PREVIEW_HOST] : [] },
})
