import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  return {
    plugins: [react()],
    // Expose only the public Supabase values needed by this Vite app.
    define: {
      'import.meta.env.NEXT_PUBLIC_SUPABASE_URL': JSON.stringify(env.NEXT_PUBLIC_SUPABASE_URL ?? ''),
      'import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/') || id.includes('/node_modules/scheduler/')) return 'framework'
            if (id.includes('/node_modules/react-router/') || id.includes('/node_modules/@remix-run/router/')) return 'router'
            if (id.includes('/node_modules/date-fns/')) return 'date-utils'
            if (id.includes('/node_modules/dexie/')) return 'storage'
          },
        },
      },
    },
    server: { proxy: { '/api': { target: env.API_PROXY_TARGET || 'http://127.0.0.1:4311', changeOrigin: true, xfwd: true } } },
    test: { environment: 'jsdom', include: ['src/**/*.test.{js,ts,tsx}'] },
  }
})
