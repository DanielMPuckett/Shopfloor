import * as React from 'react'
import type { CourseTrackDefinition, LessonGraphEdge, LessonGraphNode, LessonJoinType } from '@shared/ipc-types'
import { FieldRow } from '@components/pipeline/FieldRow'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import { lessonsAfter } from './lessonGraph'

const NO_TRACK = 'none'

export interface LessonFieldsProps {
  lesson: LessonGraphNode
  lessons: LessonGraphNode[]
  edges: LessonGraphEdge[]
  tracks: CourseTrackDefinition[]
  onChange: (patch: Partial<LessonGraphNode>) => void
  onChangeEdges: (edges: LessonGraphEdge[]) => void
  onDelete: () => void
}

/** A lesson's name, and when it opens. */
export function LessonFields({ lesson, lessons, edges, tracks, onChange, onChangeEdges, onDelete }: LessonFieldsProps): React.JSX.Element {
  const [confirming, setConfirming] = React.useState(false)
  const later = lessonsAfter(lesson.id, edges)
  const candidates = lessons.filter((l) => l.id !== lesson.id && !later.has(l.id))
  const before = new Set(edges.filter((e) => e.toLessonId === lesson.id).map((e) => e.fromLessonId))
  const named = tracks.filter((t) => t.name !== '')

  return (
    <div>
      <FieldRow label="Lesson title">
        <Input value={lesson.title} onChange={(e) => onChange({ title: e.target.value })} />
      </FieldRow>
      {candidates.length > 0 && (
        <FieldRow group label="Opens after">
          {candidates.map((l) => (
            <label key={l.id} className="flex items-center gap-2 py-0.5 text-sm text-text">
              <input
                type="checkbox"
                checked={before.has(l.id)}
                onChange={(e) =>
                  onChangeEdges(
                    e.target.checked
                      ? [...edges, { fromLessonId: l.id, toLessonId: lesson.id }]
                      : edges.filter((edge) => edge.fromLessonId !== l.id || edge.toLessonId !== lesson.id)
                  )
                }
              />
              {l.title}
            </label>
          ))}
          {before.size > 1 && (
            <Select
              className="mt-2"
              ariaLabel="How many of these come first"
              value={lesson.joinType}
              options={[
                { value: 'and', label: 'All of them' },
                { value: 'or', label: 'Any one of them' }
              ]}
              onValueChange={(joinType) => onChange({ joinType: joinType as LessonJoinType })}
            />
          )}
        </FieldRow>
      )}
      {named.length > 0 && (
        <FieldRow group label="Track">
          <Select
            ariaLabel="Track"
            value={lesson.trackName ?? NO_TRACK}
            options={[{ value: NO_TRACK, label: 'Every track' }, ...named.map((t) => ({ value: t.name, label: t.name }))]}
            onValueChange={(name) => {
              const track = named.find((t) => t.name === name)
              onChange({ trackName: track?.name ?? null, trackColor: track?.color ?? null })
            }}
          />
        </FieldRow>
      )}
      <label className="mb-4 flex items-center gap-2 text-sm text-text">
        <input type="checkbox" checked={lesson.optional} onChange={(e) => onChange({ optional: e.target.checked })} />
        Optional
      </label>
      <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setConfirming(true)}>
        Delete lesson
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          size="sm"
          title={`Delete “${lesson.title}”?`}
          footer={
            <Button
              variant="destructive"
              onClick={() => {
                setConfirming(false)
                onDelete()
              }}
            >
              Delete lesson
            </Button>
          }
        >
          <p className="text-sm text-text-muted">What is in the lesson, and any progress in it, goes with it.</p>
        </DialogContent>
      </Dialog>
    </div>
  )
}
