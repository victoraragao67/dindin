import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
  },
  test: {
    environment: 'node',
    // Para os testes das Edge Functions, que ficam fora de web/
    globals: true,
    include: ['lib/**/*.test.ts', '../supabase/functions/**/*.test.ts'],
  },
})
