import React, { useEffect, useState, useCallback } from 'react'
import { Share2, ShieldCheck, Settings as SettingsIcon } from 'lucide-react'
import type {
  LessonGraph,
  LessonGraphNode,
  LessonGraphEdge,
  LessonBlock,
  LessonBlockInput,
  TutorRule,
  TutorRuleInput,
  CourseSummary
} from '@shared/ipc-types'
import { LessonUnlockGraph } from './LessonUnlockGraph'
import { LessonContentEditor } from './LessonContentEditor'
import { TutorRulesEditor } from './TutorRulesEditor'
import { CodeTaskEditor } from './CodeTaskEditor'
import { CourseSettingsPanel } from './CourseSettingsPanel'

// ---------------------------------------------------------------------------
// M6-06 — the course-builder shell, unifying the authoring surfaces behind
// one shell (mirrors PipelineBuilder.tsx's canvas+detail-panel relationship).
// The unlock graph (M6-05) is the primary view; selecting a lesson node
// opens that lesson's content editor (M6-06's own block-list scope
// addition) in a side panel. A dedicated tab reaches the course-level tutor
// rules file (M6-07) and course settings (M6-11 — a later phase; this tab
// is a placeholder for now, per the handoff).
// ---------------------------------------------------------------------------

type ShellTab = 'graph' | 'tutor-rules' | 'settings'

export interface CourseBuilderProps {
  courseId: string
}

export function CourseBuilder({ courseId }: CourseBuilderProps): React.JSX.Element {
  const [tab, setTab] = useState<ShellTab>('graph')
  const [course, setCourse] = useState<CourseSummary | null>(null)
  const [graph, setGraph] = useState<LessonGraph | null>(null)
  const [selectedLessonId, setSelectedLessonId] = useState<string | undefined>(undefined)
  const [blocks, setBlocks] = useState<LessonBlock[]>([])
  const [courseTutorRules, setCourseTutorRules] = useState<TutorRule[]>([])
  const [codeTaskLessonId, setCodeTaskLessonId] = useState<string | null>(null)

  const reloadGraph = useCallback(() => {
    void window.shopfloor.courses.getGraph(courseId).then(setGraph)
  }, [courseId])

  const reloadCourse = useCallback(() => {
    void window.shopfloor.courses.get(courseId).then((c) => {
      setCourse(c)
      if (c?.defaultTutorRulesRef) {
        void window.shopfloor.tutorRules.get(c.defaultTutorRulesRef).then((rules) => setCourseTutorRules(rules ?? []))
      } else {
        setCourseTutorRules([])
      }
    })
  }, [courseId])

  useEffect(() => {
    reloadGraph()
    reloadCourse()
  }, [reloadGraph, reloadCourse])

  useEffect(() => {
    if (selectedLessonId == null) {
      setBlocks([])
      return
    }
    void window.shopfloor.lessonContent.listBlocks(selectedLessonId).then(setBlocks)
  }, [selectedLessonId])

  function handleSaveGraph(nodes: LessonGraphNode[], edges: LessonGraphEdge[]): void {
    void window.shopfloor.courses.saveGraph(courseId, nodes, edges).then(reloadGraph)
  }

  function handleToggleJoinType(lessonId: string): void {
    if (graph == null) return
    const nodes = graph.nodes.map((n): LessonGraphNode =>
      n.id === lessonId ? { ...n, joinType: (n.joinType === 'and' ? 'or' : 'and') } : n
    )
    setGraph({ ...graph, nodes })
    handleSaveGraph(nodes, graph.edges)
  }

  function handleAddLesson(): void {
    if (graph == null) return
    const id = crypto.randomUUID()
    const maxX = graph.nodes.length === 0 ? 20 : Math.max(...graph.nodes.map((n) => n.layoutX ?? 0)) + 240
    const newNode: LessonGraphNode = {
      id,
      title: 'New lesson',
      optional: false,
      trackName: null,
      trackColor: null,
      completionKind: 'view',
      joinType: 'and',
      tutorRulesRef: null,
      layoutX: maxX,
      layoutY: 150
    }
    const nodes = [...graph.nodes, newNode]
    setGraph({ ...graph, nodes })
    handleSaveGraph(nodes, graph.edges)
    setSelectedLessonId(id)
  }

  function handleSaveBlocks(lessonId: string, nextBlocks: LessonBlockInput[]): void {
    void window.shopfloor.lessonContent.saveBlocks(lessonId, nextBlocks).then(() => {
      void window.shopfloor.lessonContent.listBlocks(lessonId).then(setBlocks)
    })
  }

  function handleEnsureCourseRuleSetId(): string {
    // A freshly-minted id for an as-yet-unpersisted rule set — the first
    // `tutorRules:save` call for it creates the row, and we immediately
    // wire the course's `default_tutor_rules_ref` to it so it's not orphaned.
    const id = crypto.randomUUID()
    void window.shopfloor.courses.setDefaultTutorRulesRef(courseId, id).then(reloadCourse)
    return id
  }

  function handleSaveCourseTutorRules(ruleSetId: string, rules: TutorRuleInput[]): void {
    void window.shopfloor.tutorRules.save(ruleSetId, rules).then(() => {
      if (course?.defaultTutorRulesRef !== ruleSetId) {
        void window.shopfloor.courses.setDefaultTutorRulesRef(courseId, ruleSetId).then(reloadCourse)
      } else {
        void window.shopfloor.tutorRules.get(ruleSetId).then((r) => setCourseTutorRules(r ?? []))
      }
    })
  }

  if (graph == null) {
    return (
      <div className="flex items-center justify-center h-full text-sm" style={{ color: 'var(--color-text-faint)' }}>
        Loading course…
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center gap-1 px-3 border-b" style={{ borderColor: 'var(--color-border)' }}>
        {(
          [
            { id: 'graph' as const, label: 'Unlock graph', Icon: Share2 },
            { id: 'tutor-rules' as const, label: 'Tutor rules', Icon: ShieldCheck },
            { id: 'settings' as const, label: 'Settings', Icon: SettingsIcon }
          ]
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs border-b-2"
            style={{
              borderColor: tab === id ? 'var(--color-accent)' : 'transparent',
              color: tab === id ? 'var(--color-accent)' : 'var(--color-text-faint)'
            }}
          >
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>

      {tab === 'graph' && (
        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1 overflow-hidden">
            <LessonUnlockGraph
              nodes={graph.nodes}
              edges={graph.edges}
              selectedLessonId={selectedLessonId}
              onSelectLesson={setSelectedLessonId}
              onToggleJoinType={handleToggleJoinType}
              onAddLesson={handleAddLesson}
            />
          </div>
          {selectedLessonId != null && (
            <div className="border-l overflow-hidden" style={{ borderColor: 'var(--color-border)', width: 420 }}>
              <LessonContentEditor
                lessonId={selectedLessonId}
                blocks={blocks}
                onSave={(nextBlocks) => handleSaveBlocks(selectedLessonId, nextBlocks)}
                onOpenCodeTask={setCodeTaskLessonId}
              />
            </div>
          )}
        </div>
      )}

      {tab === 'tutor-rules' && (
        <div className="flex-1 overflow-auto flex justify-center">
          <TutorRulesEditor
            ruleSetId={course?.defaultTutorRulesRef ?? null}
            onEnsureRuleSetId={handleEnsureCourseRuleSetId}
            rules={courseTutorRules}
            onSave={handleSaveCourseTutorRules}
          />
        </div>
      )}

      {tab === 'settings' && course != null && (
        <div className="flex-1 overflow-auto">
          <CourseSettingsPanel
            courseId={courseId}
            sandboxMode={(course.sandboxMode as 'sandbox' | 'real-project') ?? 'sandbox'}
            onSandboxModeChange={(mode) => {
              setCourse({ ...course, sandboxMode: mode })
              void window.shopfloor.courses.setSandboxMode(courseId, mode).then(reloadCourse)
            }}
          />
        </div>
      )}

      {codeTaskLessonId != null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: 'var(--color-scrim)' }}
        >
          <div style={{ width: '92%', height: '90%', background: 'var(--color-bg)' }}>
            <CodeTaskEditor lessonId={codeTaskLessonId} onClose={() => setCodeTaskLessonId(null)} />
          </div>
        </div>
      )}
    </div>
  )
}
