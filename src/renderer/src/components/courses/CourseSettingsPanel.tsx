import * as React from 'react'
import { Plus, X } from 'lucide-react'
import type { CourseSandboxMode, CourseTrackDefinition, TutorRuleInput } from '@shared/ipc-types'
import { FieldRow } from '@components/pipeline/FieldRow'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { Textarea } from '@components/ui/Textarea'
import { TutorRulesEditor } from './TutorRulesEditor'

const PLACES: Array<{ value: CourseSandboxMode; label: string }> = [
  { value: 'sandbox', label: 'In a project made for the course' },
  { value: 'real-project', label: 'In a project the learner chooses' }
]

/** Takes over a new name when the person leaves the field, because lessons follow it. */
function TrackName({ name, taken, onRename }: { name: string; taken: string[]; onRename: (name: string) => void }): React.JSX.Element {
  const [typed, setTyped] = React.useState(name)
  const clean = typed.trim()
  const isTaken = clean !== name && taken.includes(clean)
  return (
    <Input
      aria-label="Track name"
      value={typed}
      error={isTaken ? 'There is a track with this name.' : undefined}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={() => {
        if (clean === '' || isTaken) setTyped(name)
        else if (clean !== name) onRename(clean)
      }}
    />
  )
}

export interface CourseSettingsPanelProps {
  description: string
  sandboxMode: CourseSandboxMode
  tracks: CourseTrackDefinition[]
  rules: TutorRuleInput[]
  onDescription: (description: string) => void
  onSandboxMode: (mode: CourseSandboxMode) => void
  onAddTrack: () => void
  onRenameTrack: (from: string, to: string) => void
  onRemoveTrack: (name: string) => void
  onRules: (rules: TutorRuleInput[]) => void
  onDelete: () => void
}

export function CourseSettingsPanel(props: CourseSettingsPanelProps): React.JSX.Element {
  const [confirming, setConfirming] = React.useState(false)
  const names = props.tracks.map((t) => t.name)
  return (
    <div className="max-w-2xl p-6">
      <FieldRow label="Description">
        <Textarea value={props.description} onChange={(e) => props.onDescription(e.target.value)} />
      </FieldRow>
      <FieldRow group label="Where code tasks run">
        {PLACES.map(({ value, label }) => (
          <label key={value} className="flex items-center gap-2 py-0.5 text-sm text-text">
            <input type="radio" name="sandbox-mode" checked={props.sandboxMode === value} onChange={() => props.onSandboxMode(value)} />
            {label}
          </label>
        ))}
      </FieldRow>
      <FieldRow group label="Tracks">
        {names.map((name) => (
          <div key={name} className="flex items-start gap-1 py-1">
            <div className="flex-1">
              <TrackName name={name} taken={names} onRename={(to) => props.onRenameTrack(name, to)} />
            </div>
            <Button variant="ghost" size="icon" aria-label={`Remove track ${name}`} onClick={() => props.onRemoveTrack(name)}>
              <X size={14} />
            </Button>
          </div>
        ))}
        <Button variant="outline" size="sm" className="mt-1" leftIcon={<Plus size={14} />} onClick={props.onAddTrack}>
          Add track
        </Button>
      </FieldRow>
      <FieldRow group label="Rules for the tutor">
        <TutorRulesEditor rules={props.rules} onChange={props.onRules} />
      </FieldRow>
      <div className="border-t border-border pt-4">
        <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
          Delete course
        </Button>
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          size="sm"
          title="Delete this course?"
          footer={
            <Button variant="destructive" onClick={props.onDelete}>
              Delete course
            </Button>
          }
        >
          <p className="text-sm text-text-muted">Its lessons and any progress in it go with it.</p>
        </DialogContent>
      </Dialog>
    </div>
  )
}
