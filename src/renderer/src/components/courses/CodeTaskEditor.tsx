import React, { useCallback, useEffect, useState } from 'react'
import { Play, CheckCircle2, XCircle, Circle, Plus, Upload, AlertTriangle, GripVertical, X } from 'lucide-react'
import type { CodeTaskStageSummary, CodeTaskStageInput, CodeTaskDryRunStatus } from '@shared/ipc-types'
import { FileTree } from '@components/code/FileTree'
import { T } from '@components/pipeline/graph/tokens'

// ---------------------------------------------------------------------------
// M6-09 — the code-task authoring editor, implementing
// CodeTaskAuthoringEditor.stories.tsx (UX round 3). A dedicated,
// small-vocabulary editor — never the general pipeline YAML/DAG builder, no
// model-invocation/human-gate step types anywhere here. Reuses `FileTree.tsx`
// directly (two instances, rooted at the stage's real on-disk `starting/`
// and `check/` directories — see `code-task-execution-service.ts`'s header
// comment for why those are two real directories rather than one tree with
// a visibility flag) rather than rebuilding it.
//
// Publish is blocked — hard gate, not a warning — until EVERY stage's dry
// run passes, not just the one being edited (M6-09's AC). A single-stage
// task renders one plain tab with no multi-stage chrome, per the story's
// "Key decisions".
// ---------------------------------------------------------------------------

const DOT_COLOR: Record<CodeTaskDryRunStatus, string> = {
  not_run: T.muted,
  running: T.running,
  passed: T.done,
  failed: T.failed
}

interface DraftStage extends CodeTaskStageInput {
  key: string
  startingFilesRef: string | null
  dryRunStatus: CodeTaskDryRunStatus
}

function toDrafts(stages: CodeTaskStageSummary[]): DraftStage[] {
  return stages.map((s) => ({
    key: s.id,
    id: s.id,
    testPath: s.testPath,
    runCommand: s.runCommand,
    hints: s.hints,
    startingFilesRef: s.startingFilesRef,
    dryRunStatus: s.dryRunStatus
  }))
}

function emptyStage(): DraftStage {
  return {
    key: crypto.randomUUID(),
    testPath: '',
    runCommand: '',
    hints: [],
    startingFilesRef: null,
    dryRunStatus: 'not_run'
  }
}

export interface CodeTaskEditorProps {
  lessonId: string
  title?: string
  onClose?: () => void
}

export function CodeTaskEditor({ lessonId, title, onClose }: CodeTaskEditorProps): React.JSX.Element {
  const [stages, setStages] = useState<DraftStage[] | null>(null)
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [publishBanner, setPublishBanner] = useState<string | null>(null)
  const [fileTreeReloadToken, setFileTreeReloadToken] = useState(0)

  const reload = useCallback(() => {
    void window.shopfloor.codeTask.listStages(lessonId).then((list) => {
      const drafts = list.length === 0 ? [emptyStage()] : toDrafts(list)
      setStages(drafts)
      setActiveKey((prev) => (prev != null && drafts.some((d) => d.key === prev) ? prev : drafts[0]?.key ?? null))
    })
  }, [lessonId])

  useEffect(() => {
    reload()
  }, [reload])

  function persist(next: DraftStage[]): void {
    setStages(next)
    const inputs: CodeTaskStageInput[] = next.map(({ id, testPath, runCommand, hints }) => ({
      id,
      testPath,
      runCommand,
      hints
    }))
    void window.shopfloor.codeTask.saveStages(lessonId, inputs).then((saved) => {
      const drafts = toDrafts(saved)
      setStages(drafts)
      setFileTreeReloadToken((t) => t + 1)
    })
  }

  function updateActive(patch: Partial<DraftStage>): void {
    if (stages == null || activeKey == null) return
    persist(stages.map((s) => (s.key === activeKey ? { ...s, ...patch } : s)))
  }

  async function runDryRun(stage: DraftStage): Promise<void> {
    if (stage.id == null) return
    setStages((prev) => (prev == null ? prev : prev.map((s) => (s.key === stage.key ? { ...s, dryRunStatus: 'running' } : s))))
    const result = await window.shopfloor.codeTask.dryRunStage(stage.id)
    setStages((prev) =>
      prev == null ? prev : prev.map((s) => (s.key === stage.key ? { ...s, dryRunStatus: result.passed ? 'passed' : 'failed' } : s))
    )
  }

  async function handlePublish(): Promise<void> {
    const gate = await window.shopfloor.codeTask.checkPublishGate(lessonId)
    if (gate.canPublish) {
      setPublishBanner(null)
    } else {
      setPublishBanner(
        `Can't publish yet — ${gate.failingStages
          .map((s) => `Stage ${s.stageOrder + 1} (${s.status === 'failed' ? 'dry run failing' : 'not run yet'})`)
          .join(', ')}.`
      )
    }
  }

  if (stages == null) {
    return (
      <div className="flex items-center justify-center h-full text-sm" style={{ color: T.muted }}>
        Loading code task…
      </div>
    )
  }

  const activeStage = stages.find((s) => s.key === activeKey) ?? stages.at(0)
  const publishBlocked = stages.some((s) => s.dryRunStatus !== 'passed')

  return (
    <div className="flex flex-col h-full" style={{ background: T.floor, fontFamily: T.font }}>
      <div className="flex items-center justify-between px-3 py-2 border-b" style={{ borderColor: T.line }}>
        <div className="text-sm font-semibold" style={{ color: T.ink }}>
          Code task{title ? `: ${title}` : ''}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={publishBlocked}
            title={publishBlocked ? 'Every stage needs a passing dry run before you can publish' : undefined}
            onClick={() => void handlePublish()}
            className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
            style={{
              background: publishBlocked ? 'transparent' : T.done,
              border: `1px solid ${publishBlocked ? T.muted : T.done}`,
              color: publishBlocked ? T.muted : T.floor,
              cursor: publishBlocked ? 'not-allowed' : 'pointer',
              opacity: publishBlocked ? 0.6 : 1
            }}
          >
            <Upload size={12} /> Publish
          </button>
          {onClose && (
            <button type="button" aria-label="Close" onClick={onClose} style={{ color: T.muted }}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {stages.length > 1 && (
        <div className="flex items-center border-b" style={{ borderColor: T.line }}>
          {stages.map((s, i) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setActiveKey(s.key)}
              title={i > 0 ? `Unlocks for the learner only after Stage ${i}'s check passes` : undefined}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs"
              style={{
                background: activeStage?.key === s.key ? T.ground : 'transparent',
                borderBottom: `2px solid ${activeStage?.key === s.key ? T.running : 'transparent'}`,
                color: activeStage?.key === s.key ? T.ink : T.muted
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: DOT_COLOR[s.dryRunStatus], display: 'inline-block' }} />
              Stage {i + 1}
            </button>
          ))}
          {stages.length < 10 && (
            <button
              type="button"
              onClick={() => persist([...stages, emptyStage()])}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs"
              style={{ color: T.muted }}
            >
              <Plus size={12} /> Add stage
            </button>
          )}
        </div>
      )}
      {stages.length === 1 && (
        <div className="flex justify-end px-3 py-1 border-b" style={{ borderColor: T.line }}>
          <button
            type="button"
            onClick={() => persist([...stages, emptyStage()])}
            className="flex items-center gap-1 text-xs"
            style={{ color: T.muted }}
          >
            <Plus size={12} /> Add stage
          </button>
        </div>
      )}

      {publishBanner && (
        <div
          role="alert"
          className="m-3 flex items-center gap-2 px-3 py-2 text-xs"
          style={{ border: `1px solid ${T.failed}`, background: `${T.failed}1a`, color: T.ink }}
        >
          <AlertTriangle size={14} color={T.failed} />
          {publishBanner}
        </div>
      )}

      {activeStage && (
        <div className="flex flex-1 min-h-0">
          <div className="flex flex-col" style={{ width: 260, borderRight: `1px solid ${T.line}` }}>
            {activeStage.startingFilesRef && (
              <>
                <div className="px-2.5 py-1.5 text-[11px] uppercase tracking-wide" style={{ color: T.muted, background: T.side }}>
                  Starting files — learner sees these
                </div>
                <FileTree
                  rootPath={`${activeStage.startingFilesRef}/starting`}
                  selectedPath={null}
                  dirtyPaths={new Set()}
                  onOpen={() => {}}
                  onSelect={() => {}}
                  onPathRemoved={() => {}}
                  reloadToken={fileTreeReloadToken}
                />
                <div className="px-2.5 py-1.5 text-[11px] uppercase tracking-wide" style={{ color: T.needsYou, background: T.side }}>
                  Acceptance check — hidden from learner
                </div>
                <FileTree
                  rootPath={`${activeStage.startingFilesRef}/check`}
                  selectedPath={null}
                  dirtyPaths={new Set()}
                  onOpen={() => {}}
                  onSelect={() => {}}
                  onPathRemoved={() => {}}
                  reloadToken={fileTreeReloadToken}
                />
              </>
            )}
          </div>

          <div className="flex-1 flex flex-col min-w-0 p-3 gap-3 overflow-auto">
            <div>
              <label className="block text-[11px] mb-1" style={{ color: T.muted }}>
                Test file (relative to the check/ directory)
              </label>
              <input
                value={activeStage.testPath}
                onChange={(e) => updateActive({ testPath: e.target.value })}
                placeholder="arrays.spec.ts"
                className="w-full text-xs px-2 py-1.5"
                style={{ background: T.ground, border: `1px solid ${T.line}`, color: T.ink, fontFamily: T.mono }}
              />
            </div>
            <div>
              <label className="block text-[11px] mb-1" style={{ color: T.muted }}>
                Run command
              </label>
              <input
                value={activeStage.runCommand}
                onChange={(e) => updateActive({ runCommand: e.target.value })}
                placeholder="pnpm vitest run arrays.spec.ts"
                className="w-full text-xs px-2 py-1.5"
                style={{ background: T.ground, border: `1px solid ${T.line}`, color: T.ink, fontFamily: T.mono }}
              />
            </div>

            <div className="flex items-center gap-2.5 px-2.5 py-2" style={{ borderTop: `1px solid ${T.line}` }}>
              {activeStage.dryRunStatus === 'not_run' && <Circle size={14} color={T.muted} />}
              {activeStage.dryRunStatus === 'running' && <Circle size={14} color={T.running} />}
              {activeStage.dryRunStatus === 'passed' && <CheckCircle2 size={14} color={T.done} />}
              {activeStage.dryRunStatus === 'failed' && <XCircle size={14} color={T.failed} />}
              <span className="flex-1 text-xs" style={{ color: activeStage.dryRunStatus === 'failed' ? T.failed : T.ink }}>
                {activeStage.dryRunStatus === 'not_run' && 'Dry run not run yet for this stage.'}
                {activeStage.dryRunStatus === 'running' && 'Running…'}
                {activeStage.dryRunStatus === 'passed' && 'Dry run passed against your own starting files.'}
                {activeStage.dryRunStatus === 'failed' && 'Dry run failed against your starting files.'}
              </span>
              <button
                type="button"
                disabled={activeStage.id == null || activeStage.dryRunStatus === 'running'}
                onClick={() => void runDryRun(activeStage)}
                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
                style={{ border: `1px solid ${T.muted}`, color: T.muted }}
              >
                <Play size={11} /> Run dry run
              </button>
            </div>
          </div>

          <div style={{ width: 300, borderLeft: `1px solid ${T.line}` }} className="overflow-auto p-3">
            <div className="text-[11px] uppercase tracking-wide mb-2" style={{ color: T.muted }}>
              Hints — revealed one at a time, in order
            </div>
            {activeStage.hints.length === 0 && (
              <div className="text-xs mb-2" style={{ color: T.muted }}>
                No hints yet for this stage.
              </div>
            )}
            {activeStage.hints.map((hint, i) => (
              <div key={i} className="flex items-start gap-2 mb-1.5">
                <span style={{ color: T.muted }}>
                  <GripVertical size={13} />
                </span>
                <span className="text-[11px] w-4" style={{ color: T.muted }}>
                  {i + 1}.
                </span>
                <textarea
                  value={hint}
                  onChange={(e) => {
                    const nextHints = activeStage.hints.slice()
                    nextHints[i] = e.target.value
                    updateActive({ hints: nextHints })
                  }}
                  rows={2}
                  className="flex-1 text-xs px-1.5 py-1"
                  style={{ background: T.ground, border: `1px solid ${T.line}`, color: T.ink }}
                />
                <button
                  type="button"
                  aria-label="Remove hint"
                  onClick={() => updateActive({ hints: activeStage.hints.filter((_, idx) => idx !== i) })}
                  style={{ color: T.muted }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => updateActive({ hints: [...activeStage.hints, ''] })}
              className="flex items-center gap-1.5 mt-1 text-[11px] px-2.5 py-1"
              style={{ border: `1px dashed ${T.muted}`, color: T.muted }}
            >
              <Plus size={11} /> Add hint
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
