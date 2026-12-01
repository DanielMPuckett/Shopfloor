/**
 * Mock for window.shopfloor (Electron preload IPC).
 * Used in Storybook so components that call window.shopfloor.* don't crash
 * when running outside Electron.
 */
export const mockShopfloorIpc = {
  projects: {
    register: async (_path: string) => ({
      id: 'mock-1',
      name: 'Mock Project',
      path: '/mock/path',
      createdAt: Date.now(),
      updatedAt: Date.now()
    }),
    list: async () => [
      { id: 'mock-1', name: 'Mock Project', path: '/mock/path', createdAt: Date.now(), updatedAt: Date.now() }
    ],
    openDialog: async () => null,
    createYaml: async () => {}
  },
  tasks: {
    create: async () => ({ id: 'task-1', title: 'Mock Task', status: 'pending' }),
    list: async () => []
  },
  runs: {
    get: async () => null,
    submit: async () => ({ runId: 'run-1' })
  },
  settings: {
    getTheme: async () => 'light' as const,
    setTheme: async () => {}
  },
  providers: {
    ping: async () => false,
    listModels: async () => []
  },
  worktrees: {
    listSessions: async () => [],
    cleanupOrphans: async () => {}
  }
}
