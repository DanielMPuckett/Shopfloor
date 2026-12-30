import { defineConfig } from 'vitest/config'
import { resolve } from 'path'
import react from '@vitejs/plugin-react'
import { licenseList } from './licenses'

export default defineConfig({
  plugins: [react(), licenseList()],
  test: {
    environment: 'node',
    // 'threads' instead of the default 'forks': this Windows dev box hits a
    // native better-sqlite3/tinypool worker-crash flake under 'forks'
    // ("Worker exited unexpectedly") that never reproduced under 'threads'
    // across repeated verification during Milestone 4 (docs/MAINTENANCE.md
    // §8) — confirmed as the actual root cause of that flake, not just a
    // workaround to retry with.
    pool: 'threads',
    // Many tests run the real git, and starting a program takes far longer on Windows.
    // So does preparing and clearing up, which wait for the same git and disk.
    testTimeout: process.platform === 'win32' ? 30_000 : 5_000,
    hookTimeout: process.platform === 'win32' ? 30_000 : 10_000,
    globalSetup: ['src/shared/testing/keep-sqlite-loaded.ts', 'src/main/testing/set-up-windows.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'src/**/__tests__/**/*.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**', 'out/**', 'dist/**'],
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer/src'),
      '@components': resolve(__dirname, 'src/renderer/src/components'),
      '@pages': resolve(__dirname, 'src/renderer/src/pages'),
      '@stores': resolve(__dirname, 'src/renderer/src/stores')
    }
  }
})
