import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // Para os testes das Edge Functions, que ficam fora de web/
    globals: true,
    include: ['lib/**/*.test.ts', '../supabase/functions/**/*.test.ts'],
  },
})
