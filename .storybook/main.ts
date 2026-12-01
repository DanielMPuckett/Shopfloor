import type { StorybookConfig } from '@storybook/react-vite'
import { resolve } from 'path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const config: StorybookConfig = {
  stories: ['../src/stories/**/*.mdx', '../src/stories/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  addons: [
    '@storybook/addon-essentials',
    '@storybook/addon-interactions',
    '@storybook/addon-a11y',
    '@storybook/addon-themes'
  ],
  framework: {
    name: '@storybook/react-vite',
    options: {}
  },
  viteFinal: async (config) => {
    config.plugins = [
      ...(config.plugins ?? []),
      react(),       // explicit React plugin ensures automatic JSX runtime for all story files
      tailwindcss()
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
