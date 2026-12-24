import React from 'react'
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { ToastProvider } from './components/ui/Toast'
import { EmptyState } from './pages/EmptyState'
import { ProjectTasks } from './pages/ProjectTasks'
import { ProjectSettings } from './pages/ProjectSettings'
import { Settings } from './pages/Settings'
import { QuestBoard } from './pages/QuestBoard'
import { BossFights } from './pages/BossFights'
import { GradeHistory } from './pages/GradeHistory'
import { ProjectPipeline } from './pages/ProjectPipeline'
import { Mastery } from './pages/Mastery'
import { MasteryChallengeRoute } from './pages/MasteryChallengeRoute'

function RootRedirect(): React.JSX.Element {
  // S1-04 will register projects; for now, always show empty state
  return <Navigate to="/empty" replace />
}

function App(): React.JSX.Element {
  return (
    <HashRouter>
      <ToastProvider />
      <Routes>
        {/* Layout route — AppShell wraps all pages */}
        <Route element={<AppShell />}>
          <Route index element={<RootRedirect />} />
          <Route path="empty" element={<EmptyState />} />
          <Route path="projects/:id/tasks" element={<ProjectTasks />} />
          <Route path="projects/:id/settings" element={<ProjectSettings />} />
          <Route path="projects/:id/quests" element={<QuestBoard />} />
          <Route path="projects/:id/bosses" element={<BossFights />} />
          <Route path="projects/:id/improvement" element={<GradeHistory />} />
          <Route path="projects/:id/pipeline" element={<ProjectPipeline />} />
          <Route path="settings" element={<Settings />} />
          <Route path="mastery" element={<Mastery />} />
          <Route path="mastery/challenge/:challengeId" element={<MasteryChallengeRoute />} />
          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}

export default App
