// This file has been automatically migrated to valid ESM format by Storybook.
import { fileURLToPath } from 'node:url'
import type { StorybookConfig } from '@storybook/react-vite'
import { resolve, dirname } from 'path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { skipMonacoWorkers } from '../monaco-workers'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const config: StorybookConfig = {
  stories: ['../src/stories/**/*.mdx', '../src/stories/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  addons: [
    '@storybook/addon-a11y',
    '@storybook/addon-themes',
    '@storybook/addon-mcp',
    '@storybook/addon-docs'
  ],
  framework: {
    name: '@storybook/react-vite',
    options: {}
  },
  viteFinal: async (config) => {
    config.plugins = [
      ...(config.plugins ?? []),
      react(),       // explicit React plugin ensures automatic JSX runtime for all story files
      tailwindcss(),
      skipMonacoWorkers()
    ]
    config.resolve = config.resolve ?? {}
    config.resolve.alias = {
      ...config.resolve.alias,
      '@renderer': resolve(__dirname, '../src/renderer/src'),
      '@shared': resolve(__dirname, '../src/shared'),
      '@components': resolve(__dirname, '../src/renderer/src/components'),
      '@pages': resolve(__dirname, '../src/renderer/src/pages'),
      '@stores': resolve(__dirname, '../src/renderer/src/stores')
    }
    return config
  }
}

export default config
