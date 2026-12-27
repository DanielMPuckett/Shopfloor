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
    submit: async () => ({ runId: 'run-1' }),
    getActivePauses: async () => [],
    getLimit: async () => 1,
    setLimit: async () => {}
  },
  // Post-milestone-5 rule-override display ticket: MissionHUD renders
  // RuleOverridesPanel unconditionally, so this stub needs to exist for any
  // story that mounts MissionHUD. No story simulates a recorded override
  // today, so an empty list (panel renders nothing) is the right default.
  ruleOverrides: {
    listForRun: async () => []
  },
  settings: {
    getTheme: async () => 'light' as const,
    setTheme: async () => {},
    // Defaults to "already answered" (familiar) so stories that render
    // ProjectSetupWizard directly land on today's step 1 ("name") rather than
    // the new experience-level step — matching existing story expectations.
    getExperienceLevel: async () => 'familiar' as const,
    setExperienceLevel: async () => {}
  },
  providers: {
    ping: async () => false,
    listModels: async () => [],
    listEvaluationModels: async () => []
  },
  mastery: {
    // M3-06 moved the XP readout + challenge-ready listener from Sidebar.tsx
    // into AppRail.tsx, which is now mounted (via AppShell) in every story
    // that renders AppShell — so this stub needs to exist unconditionally.
    getXp: async () => 0,
    onChallengeReady: () => () => {}
  },
  worktrees: {
    listSessions: async () => [],
    cleanupOrphans: async () => {},
    getForRun: async () => null
  },
  // M4-04: TerminalPane calls these on mount/unmount — stub so any story
  // that renders it doesn't crash outside Electron. No data/exit events
  // ever fire in Storybook; the pane just shows an empty, inert terminal.
  terminal: {
    open: async () => ({ sessionId: 'mock-terminal-1' }),
    write: async () => {},
    resize: async () => {},
    close: async () => {},
    onData: () => () => {},
    onExit: () => () => {}
  },
  // M4-05: FileTree/FileEditorPane call these — stub so any story that
  // renders them doesn't crash outside Electron. No disk-change events ever
  // fire in Storybook, so the conflict banner never appears in a story
  // unless the story itself simulates it.
  files: {
    list: async () => [],
    read: async () => ({ content: '', binary: false }),
    readAtHead: async () => ({ content: null }),
    write: async () => {},
    create: async () => {},
    delete: async () => {},
    rename: async () => {},
    watch: async () => {},
    unwatch: async () => {},
    onChanged: () => () => {}
  },
  // M4-08: LogsPane's dev-server section calls these — stub so any story
  // that renders it doesn't crash outside Electron. No output ever streams
  // in Storybook unless the story itself simulates it.
  devServer: {
    getOutput: async () => [],
    watch: async () => {},
    unwatch: async () => {},
    onData: () => () => {},
    getStatus: async () => null,
    // QA fix round: Preview pane's Start/Stop control stubs.
    start: async () => ({ started: false, port: null }),
    stop: async () => {},
    hasStartScript: async () => false
  }
}
