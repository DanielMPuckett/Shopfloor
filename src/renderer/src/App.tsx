import React from 'react'
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import { AppShell } from './components/AppShell'
import { ToastProvider } from './components/ui/Toast'
import { EmptyState } from './pages/EmptyState'
import { ProjectTasks } from './pages/ProjectTasks'
import { ProjectSettings } from './pages/ProjectSettings'
import { Settings } from './pages/Settings'
import { Board } from './pages/Board'
import { TechDebt } from './pages/TechDebt'
import { GradeHistory } from './pages/GradeHistory'
import { ToolLibraryPage } from './pages/ToolLibraryPage'
import { ToolsPage } from './pages/ToolsPage'
import { ToolPage } from './pages/ToolPage'
import { ProjectPipeline } from './pages/ProjectPipeline'
import { Metrics } from './pages/Metrics'
import { Evaluation } from './pages/Evaluation'
import { Exercise } from './pages/Exercise'
import { Exercises } from './pages/Exercises'
import { Library } from './pages/Library'
import { Hub } from './pages/Hub'
import { Learn } from './pages/Learn'
import { LearnCourse } from './pages/LearnCourse'
import { EditCourse } from './pages/EditCourse'
import { ProjectReview } from './pages/ProjectReview'
import { ProjectCode } from './pages/ProjectCode'
import { RunCode } from './pages/RunCode'

// M3-07: fixes the long-dead stub above (it always redirected to /empty,
// regardless of whether any projects were registered — a leftover from
// before project registration existed at all). "/" now lands on the real
// Hub once at least one project is registered, and on the existing
// EmptyState picker otherwise. Waits on `projectsLoaded` rather than
// `projects.length` alone so the very first render (before AppShell's
// `initialize()` call resolves) doesn't redirect to /empty before the real
// project list has even loaded.
function RootRedirect(): React.JSX.Element | null {
  const projects = useAppStore((s) => s.projects)
  const projectsLoaded = useAppStore((s) => s.projectsLoaded)

  if (!projectsLoaded) return null

  return <Navigate to={projects.length > 0 ? '/hub' : '/empty'} replace />
}

function App(): React.JSX.Element {
  return (
    // Without transitions: a page change while the app still starts would lose
    // against RootRedirect, which reads the address before the change shows.
    <HashRouter useTransitions={false}>
      <ToastProvider />
      <Routes>
        {/* Layout route — AppShell wraps all pages */}
        <Route element={<AppShell />}>
          <Route index element={<RootRedirect />} />
          <Route path="empty" element={<EmptyState />} />
          <Route path="hub" element={<Hub />} />
          {/* App-wide cross-project view (M3-08) — entry point is a new
              TopBar link, separate from Hub (M3-07's cross-project "needs
              you" aggregation); see TopBar.tsx. */}
          <Route path="board" element={<Board />} />
          <Route path="learn" element={<Learn />} />
          <Route path="learn/:courseId" element={<LearnCourse />} />
          <Route path="learn/:courseId/edit" element={<EditCourse />} />
          <Route path="projects/:id/tasks" element={<ProjectTasks />} />
          <Route path="projects/:id/settings" element={<ProjectSettings />} />
          <Route path="projects/:id/board" element={<Board />} />
          <Route path="projects/:id/tech-debt" element={<TechDebt />} />
          <Route path="projects/:id/improvement" element={<GradeHistory />} />
          <Route path="projects/:id/tools" element={<ToolsPage />} />
          <Route path="projects/:id/tools/:toolId" element={<ToolPage />} />
          <Route path="projects/:id/pipeline" element={<ProjectPipeline />} />
          <Route path="projects/:id/review" element={<ProjectReview />} />
          {/* M5-03: effectiveness/efficiency metrics, per pipeline and per node. */}
          <Route path="projects/:id/metrics" element={<Metrics />} />
          {/* M5-09: the evaluation matrix — quality/time/usage comparison across models. */}
          <Route path="projects/:id/evaluation" element={<Evaluation />} />
          <Route path="projects/:id/code" element={<ProjectCode />} />
          {/* M4-09: run/task-scoped Code screen — same component, different
              worktree-vs-checkout scoping. See RunCode.tsx. */}
          <Route path="projects/:id/runs/:runId/code" element={<RunCode />} />
          <Route path="settings" element={<Settings />} />
          <Route path="library" element={<Library />} />
          <Route path="library/:kind" element={<ToolLibraryPage />} />
          <Route path="projects/:id/runs/:runId/exercise" element={<Exercise />} />
          <Route path="exercises" element={<Exercises />} />
          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}

export default App
