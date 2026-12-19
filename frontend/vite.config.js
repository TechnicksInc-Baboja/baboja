import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const https = env.DEV_HTTPS_PFX_PATH
    ? {
        pfx: readFileSync(resolve(process.cwd(), env.DEV_HTTPS_PFX_PATH)),
        passphrase: env.DEV_HTTPS_PFX_PASSWORD,
      }
    : undefined

  return {
    plugins: [
      tailwindcss(),
      react(),
    ],
    server: {
      // The LAN certificate must be trusted by each device using WebRTC.
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      https,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
        '/ws': {
          target: 'ws://127.0.0.1:8000',
          ws: true,
        },
        '/media': {
          target: 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
  }
})