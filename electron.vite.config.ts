import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { licenseList } from './licenses'
import { skipMonacoWorkers } from './monaco-workers'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        // The app, the `shopfloor` command that its pipeline steps use, and the thread that reads a capture
        input: { index: resolve('src/main/index.ts'), cli: resolve('src/main/cli.ts'), 'capture-worker': resolve('src/main/tools/packet-analyzer/worker.ts') }
      }
    },
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared'),
        '@components': resolve('src/renderer/src/components'),
        '@pages': resolve('src/renderer/src/pages'),
        '@stores': resolve('src/renderer/src/stores')
      }
    },
    plugins: [react(), tailwindcss(), skipMonacoWorkers(), licenseList()]
  }
})
