import { create } from 'zustand'
import type { Project } from '@shared/ipc-types'

export type Theme = 'light' | 'dark'
export type PersistedTheme = 'light' | 'dark' | 'system'

interface AppState {
  theme: Theme
  persistedTheme: PersistedTheme
  projects: Project[]
  // M3-07: lets RootRedirect (App.tsx) tell "no projects yet" apart from
  // "haven't loaded the project list yet" — without this it would always
  // redirect to /empty on the very first render, since `projects` starts as
  // `[]` until `initialize()`'s async projects.list() call resolves.
  projectsLoaded: boolean
  activeProjectId: string | null
  commandPaletteOpen: boolean
}

interface AppActions {
  setTheme: (persisted: PersistedTheme) => void
  setProjects: (projects: Project[]) => void
  setActiveProjectId: (id: string | null) => void
  setCommandPaletteOpen: (open: boolean) => void
  initialize: () => Promise<void>
}

export type AppStore = AppState & AppActions

/**
 * Themes that have a full set of colours in index.css. Shopfloor is dark first:
 * add 'light' here once [data-theme='light'] exists there, and the theme switch
 * in the More menu comes back by itself.
 */
export const AVAILABLE_THEMES: readonly Theme[] = ['dark']

function resolveTheme(persisted: PersistedTheme): Theme {
  if (AVAILABLE_THEMES.length === 1) return AVAILABLE_THEMES[0]
  if (persisted === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return persisted
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme)
}

export const useAppStore = create<AppStore>((set) => ({
  // State
  theme: 'dark',
  persistedTheme: 'system',
  projects: [],
  projectsLoaded: false,
  activeProjectId: null,
  commandPaletteOpen: false,

  // Actions
  setTheme: (persisted) => {
    const resolved = resolveTheme(persisted)
    applyTheme(resolved)
    set({ theme: resolved, persistedTheme: persisted })
    if (typeof window !== 'undefined' && window.shopfloor?.settings != null) {
      void window.shopfloor.settings.setTheme(persisted).catch(() => {
        // Settings persistence not yet available — ignore silently
      })
    }
  },

  setProjects: (projects) => set({ projects }),

  setActiveProjectId: (id) => set({ activeProjectId: id }),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

  initialize: async () => {
    // Load persisted theme
    if (typeof window !== 'undefined' && window.shopfloor?.settings != null) {
      try {
        const persisted = await window.shopfloor.settings.getTheme()
        const resolved = resolveTheme(persisted)
        applyTheme(resolved)
        set({ theme: resolved, persistedTheme: persisted })
      } catch {
        // Settings not available yet — keep default
      }
    }

    // Load projects
    if (typeof window !== 'undefined' && window.shopfloor?.projects != null) {
      try {
        const projects = await window.shopfloor.projects.list()
        set({ projects, projectsLoaded: true })
      } catch {
        // Projects not available yet — keep empty, but still mark as
        // "loaded" so RootRedirect doesn't wait forever on a call that
        // already failed.
        set({ projectsLoaded: true })
      }
    } else {
      // No preload bridge at all (e.g. a renderer-only test harness) —
      // nothing to wait for.
      set({ projectsLoaded: true })
    }
  }
}))
