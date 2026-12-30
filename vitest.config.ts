import { defineConfig } from 'vitest/config'
import { resolve } from 'path'
import react from '@vitejs/plugin-react'
import { licenseList } from './licenses'

export default defineConfig({
  plugins: [react(), licenseList()],
  test: {
    environment: 'node',
    // Threads, because a process per file crashed on a Windows computer when it ended. But there, two threads
    // that start a program at the same moment can give each other's program the same pipe: git then only
    // seems to end when the other one does, up to a minute later. So GitHub's Windows uses processes.
    // docs/MAINTENANCE.md section 8 has both stories.
    pool: process.platform === 'win32' && process.env['CI'] != null ? 'forks' : 'threads',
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
