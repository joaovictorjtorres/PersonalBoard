import { cloudflareTest } from '@cloudflare/vitest-pool-workers'
import { defineConfig } from 'vitest/config'

// vitest-pool-workers 0.23 no longer has defineWorkersConfig / singleWorker / isolatedStorage:
// the pool is a Vite plugin, a single worker is the only mode and storage is not isolated per test.
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' } })],
  // Os testes do TableDO usam esperas reais (limite de 5 pedidos/s); no runner do GitHub 5 s é pouco.
  test: { testTimeout: 15_000 },
})
