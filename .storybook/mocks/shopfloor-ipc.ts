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
  },
  // Milestone 6 Phase 2 — courses (M6-04/M6-05/M6-06/M6-07). Stub so any
  // story rendering the course-builder shell/canvas/editors doesn't crash
  // outside Electron.
  courses: {
    export: async () => ({ versionStamp: '', filePath: '' }),
    import: async () => ({ courseId: '', reconciliation: { droppedLessonTitles: [], addedLessonCount: 0 } }),
    get: async () => null,
    setDefaultTutorRulesRef: async () => {},
    getGraph: async () => ({ nodes: [], edges: [] }),
    saveGraph: async () => {},
    deleteLesson: async () => {},
    setSandboxMode: async () => {},
    getTrackDefinitions: async () => [],
    saveTrackDefinitions: async () => {},
    // Milestone 6 Phase 5 (final) — M6-14 course list/player.
    list: async () => [],
    getSidebar: async () => ({
      courseTitle: '',
      lessons: [],
      trackChoice: null,
      currentTrack: null,
      totalLessons: 0,
      completedLessons: 0,
      courseComplete: false
    }),
    chooseTrack: async () => {},
    completeLesson: async () => {},
    getEnrollment: async () => ({
      enrollmentId: '',
      currentTrack: null,
      realProjectId: null,
      lastSeenVersionStamp: null
    }),
    setRealProject: async () => {},
    openImportDialog: async () => null
  },
  tutorRules: {
    get: async () => null,
    save: async () => {},
    checkFileWrite: async () => ({ allowed: true, reason: null })
  },
  lessonContent: {
    listBlocks: async () => [],
    saveBlocks: async () => {},
    generateFromDescription: async () => ({ ok: false, message: 'Not available in Storybook' }),
    gradeOpenEnded: async () => ({ ok: false, message: 'Not available in Storybook' })
  },
  // Milestone 6 Phase 3 — tutor activity feed + code-task authoring/execution.
  lessonActivity: {
    list: async () => [],
    recordAsk: async () => ({ id: '', lessonId: '', actor: 'learner', kind: 'ask', content: '', createdAt: 0 })
  },
  tutorAgent: {
    invokeFileWrite: async () => ({ entries: [], blocked: false })
  },
  codeTask: {
    listStages: async () => [],
    saveStages: async () => [],
    dryRunStage: async () => ({ passed: true, output: '' }),
    submitStage: async () => ({ passed: true, output: '' }),
    checkPublishGate: async () => ({ canPublish: true, failingStages: [] })
  }
}
