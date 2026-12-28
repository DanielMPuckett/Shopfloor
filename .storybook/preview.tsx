import React from 'react'
import type { Preview, Decorator } from '@storybook/react-vite'
import { withThemeByDataAttribute } from '@storybook/addon-themes'
import { useAppStore } from '../src/renderer/src/stores/appStore'
import { mockShopfloorIpc } from './mocks/shopfloor-ipc'
import '../src/renderer/src/index.css'

// NOTE: No global withRouter decorator — stories that use router hooks
// (AppShell, ProjectRegistration, TaskSubmission) provide their own MemoryRouter.
// A global MemoryRouter would cause "You cannot render a <Router> inside another
// <Router>" for those stories, since React Router 6 forbids nested Router instances.

// ── Mock window.shopfloor (Electron IPC) ──────────────────────────
const withIpcMock: Decorator = (Story) => {
  if (typeof window !== 'undefined' && window.shopfloor == null) {
    // @ts-expect-error mock — preload not present in Storybook
    window.shopfloor = mockShopfloorIpc
  }
  if (typeof window !== 'undefined' && window.electron == null) {
    // @ts-expect-error mock: components only subscribe to events through this
    window.electron = { ipcRenderer: { on: () => () => {}, send: () => {}, invoke: async () => undefined } }
  }
  return <Story />
}

// ── Fix 4: Reset Zustand store between stories ─────────────────────
const withStoreReset: Decorator = (Story) => {
  useAppStore.setState({
    theme: 'dark',
    projects: [],
    activeProjectId: null,
    commandPaletteOpen: false
  })
  return <Story />
}

const preview: Preview = {
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i
      }
    },
    viewport: {
      options: {
        mobile: {
          name: 'Mobile (375px)',
          styles: { width: '375px', height: '812px' }
        },
        tablet: {
          name: 'Tablet (768px)',
          styles: { width: '768px', height: '1024px' }
        },
        compact: {
          name: 'Compact (1280px)',
          styles: { width: '1280px', height: '800px' }
        },
        standard: {
          name: 'Standard (1440px)',
          styles: { width: '1440px', height: '900px' }
        },
        wide: {
          name: 'Wide (1920px)',
          styles: { width: '1920px', height: '1080px' }
        }
      }
    }
  },
  decorators: [
    // Dark first, like the app (see AVAILABLE_THEMES in stores/appStore.ts).
    // Add `light: 'light'` here when index.css has a light theme.
    withThemeByDataAttribute({
      themes: { dark: 'dark' },
      defaultTheme: 'dark',
      attributeName: 'data-theme'
    }),
    withIpcMock,
    withStoreReset
  ]
}

export default preview
