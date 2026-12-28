import { defineConfig, mergeConfig } from 'vitest/config'
import base from './vitest.config'

// The tests that use real AI tools: `pnpm test:real`. See docs/RELEASING.md.
const config = mergeConfig(base, defineConfig({ test: { testTimeout: 15 * 60_000, reporters: ['verbose'] } }))
config.test.include = ['src/main/real-tests/**/*.real.ts']
export default config
