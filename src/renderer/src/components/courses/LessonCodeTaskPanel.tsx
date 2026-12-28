import React, { useEffect, useState } from 'react'
import { Play, CheckCircle2, XCircle, Loader2, GitBranch } from 'lucide-react'
import type { CodeTaskStageSummary } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// M6-14 — the learner-facing code-task panel from LessonCodeTask.stories.tsx,
// wired to M6-10's real `code-task:submit-stage` IPC channel (which runs a
// real disposable worktree via `gradeStage`) instead of the story's mocked
// setTimeout transitions. Grading is explicit-submit only ("Check my work")
// — never on save, never continuous (grill decision #29) — and stage N+1 is
// gated behind stage N's own submit passing (grill decision #31), tracked
// here as session-local state: this panel has no IPC to read PAST stage
// progress back (none exists yet — `code_task_stage_progress` is written by
// `gradeStage` but nothing reads it back per-stage), so a learner who
// reloads mid-task restarts the gate at stage 1 for this session. Documented
// as a deliberate scope limit in the implementation summary, not silently
// guessed past.
//
// Reuses the pipeline graph's literal state-color tokens per the story's own
// "Key decisions" (not reinvented similar colors) — the dark "floor" switch
// is the whole point: it should look like dropping into the real execution
// engine, not a lesser simulation.
// ---------------------------------------------------------------------------

const T = {
  floor: '#1e2427',
  ground: '#2b3235',
  line: '#414b4f',
  ink: '#e9ece7',
  muted: '#9eabaf',
  running: '#5aa9e6',
  done: '#4fb3a9',
  failed: '#e4572e',
  font: '"Barlow Semi Condensed", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace'
}

type StageState = 'idle' | 'running' | 'passed' | 'failed'

export interface LessonCodeTaskPanelProps {
  codeTaskLessonId: string
  isRealProjectCourse: boolean
  onAllStagesPassed: () => void
}

export function LessonCodeTaskPanel({
  codeTaskLessonId,
  isRealProjectCourse,
  onAllStagesPassed
}: LessonCodeTaskPanelProps): React.JSX.Element | null {
  const [stages, setStages] = useState<CodeTaskStageSummary[] | null>(null)
  const [stageIndex, setStageIndex] = useState(0)
  const [state, setState] = useState<StageState>('idle')
  const [output, setOutput] = useState('')

  useEffect(() => {
    setStages(null)
    setStageIndex(0)
    setState('idle')
    setOutput('')
    void window.shopfloor.codeTask.listStages(codeTaskLessonId).then(setStages)
  }, [codeTaskLessonId])

  if (stages == null) return null
  if (stages.length === 0) return null

  const stage = stages[stageIndex]
  const isLastStage = stageIndex === stages.length - 1

  async function runStage(): Promise<void> {
    setState('running')
    setOutput('')
    try {
      const result = await window.shopfloor.codeTask.submitStage(stage.id)
      setOutput(result.output)
      if (result.passed) {
        setState('passed')
        if (isLastStage) {
          onAllStagesPassed()
        }
      } else {
        setState('failed')
      }
    } catch (err) {
      setState('failed')
      setOutput(err instanceof Error ? err.message : String(err))
    }
  }

  function retry(): void {
    setState('idle')
    setOutput('')
  }

  function nextStage(): void {
    setStageIndex((i) => i + 1)
    setState('idle')
    setOutput('')
  }

  return (
    <div
      style={{
        fontFamily: T.font,
        background: T.floor,
        border: `1px solid ${T.line}`,
        borderRadius: 6,
        color: T.ink,
        maxWidth: 640,
        overflow: 'hidden'
      }}
    >
      <div
        style={{
          padding: '10px 14px',
          borderBottom: `1px solid ${T.line}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600 }}>
          Code task{stages.length > 1 ? ` — stage ${stageIndex + 1} of ${stages.length}` : ''}
        </div>
        {state === 'idle' && (
          <button
            onClick={() => void runStage()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: T.running,
              color: T.floor,
              border: 'none',
              borderRadius: 4,
              padding: '5px 12px',
              fontFamily: T.font,
              fontSize: 12,
              cursor: 'pointer'
            }}
          >
            <Play size={12} /> Check my work
          </button>
        )}
        {state === 'failed' && (
          <button
            onClick={retry}
            style={{
              background: 'transparent',
              color: T.muted,
              border: `1px solid ${T.muted}`,
              borderRadius: 4,
              padding: '5px 12px',
              fontFamily: T.font,
              fontSize: 12,
              cursor: 'pointer'
            }}
          >
            Retry in a fresh sandbox
          </button>
        )}
        {state === 'passed' && !isLastStage && (
          <button
            onClick={nextStage}
            style={{
              background: T.done,
              color: T.floor,
              border: 'none',
              borderRadius: 4,
              padding: '5px 12px',
              fontFamily: T.font,
              fontSize: 12,
              cursor: 'pointer'
            }}
          >
            Next stage
          </button>
        )}
      </div>

      {state === 'idle' && (
        <div style={{ padding: 14, fontSize: 12.5, color: T.muted }}>
          Checking this runs a real, disposable {isRealProjectCourse ? 'run against your project' : 'sandbox'} —
          grading only happens when you click "Check my work."
        </div>
      )}

      {state !== 'idle' && (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 14px',
              fontSize: 11.5,
              color: T.muted,
              borderBottom: `1px solid ${T.line}`
            }}
          >
            <GitBranch size={12} />
            {state === 'running'
              ? isRealProjectCourse
                ? 'Running in your project'
                : 'Running in sandbox'
              : isRealProjectCourse
                ? 'Ran in your project'
                : 'Ran in sandbox'}
            {state === 'running' && <Loader2 size={12} className="animate-spin" style={{ marginLeft: 2 }} />}
          </div>
          <pre
            style={{
              margin: 0,
              padding: 12,
              fontFamily: T.mono,
              fontSize: 11.5,
              lineHeight: 1.6,
              color: T.muted,
              background: T.ground,
              maxHeight: 160,
              overflow: 'auto'
            }}
          >
            {output || (state === 'running' ? 'Running…' : '')}
          </pre>
          <div style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
            {state === 'passed' && <CheckCircle2 size={14} color={T.done} />}
            {state === 'failed' && <XCircle size={14} color={T.failed} />}
            {state === 'running' && <Loader2 size={14} color={T.muted} className="animate-spin" />}
            <span style={{ color: state === 'failed' ? T.failed : T.ink }}>
              {state === 'passed' && (isLastStage ? 'All stages passed.' : 'Stage passed.')}
              {state === 'failed' && 'Acceptance check failed.'}
              {state === 'running' && 'Checking acceptance criteria…'}
            </span>
          </div>
        </>
      )}
    </div>
  )
}
