import * as React from 'react'
import type { LibraryItem, LibraryItemKind, LocalLibraryCopy } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { StateLabel } from '@components/ui/StateLabel'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import { ItemProjects } from './ItemProjects'
import { WritingAssistant } from './WritingAssistant'

/** What is open: a new item, one in the library, or a project's own copy of one. */
export type LibraryTarget =
  | { type: 'new'; kind: LibraryItemKind }
  | { type: 'item'; item: LibraryItem }
  | { type: 'copy'; item: LibraryItem; copy: LocalLibraryCopy; projectName: string; projectPath: string }

export const KIND_LABEL: Record<LibraryItemKind, string> = {
  skill: 'Skill', prompt: 'Prompt', persona: 'Persona', rule: 'Rule', tool: 'Tool'
}

export interface LibraryItemEditorProps {
  target: LibraryTarget
  /** Shows something else, because the person asked for it. */
  onOpen: (target: LibraryTarget) => void
  /** What is open, as it is now that it is saved. */
  onSaved: (target: LibraryTarget) => void
  onUnsaved: (unsaved: boolean) => void
}

/** Writes an item for the library, or the copy that a project has of it (ADR-012). */
export function LibraryItemEditor({ target, onOpen, onSaved, onUnsaved }: LibraryItemEditorProps): React.JSX.Element {
  const saved = target.type === 'new' ? '' : target.type === 'item' ? target.item.content : target.copy.content
  const kind = target.type === 'new' ? target.kind : target.item.kind
  const [name, setName] = React.useState(target.type === 'new' ? '' : target.item.name)
  const [content, setContent] = React.useState(saved)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const unsaved = content !== saved || (target.type === 'new' && name !== '')
  React.useEffect(() => {
    onUnsaved(unsaved)
    return () => onUnsaved(false)
  }, [unsaved, onUnsaved])

  async function run(call: () => Promise<void>, failed: string): Promise<void> {
    setSaving(true)
    setError(null)
    try {
      await call()
    } catch (err) {
      setError(errorReason(err, failed))
    }
    setSaving(false)
  }

  const save = (): Promise<void> =>
    run(async () => {
      const { library } = window.shopfloor
      if (target.type === 'copy') {
        onSaved({ ...target, copy: await library.updateLocalCopy(target.projectPath, target.copy.id, content) })
        return
      }
      const item =
        target.type === 'new'
          ? await library.createItem({ kind, name: name.trim(), content })
          : await library.updateItem(target.item.id, content, target.item.version)
      onSaved({ type: 'item', item })
    }, 'It could not be saved.')

  const publish = (): Promise<void> =>
    run(async () => {
      if (target.type !== 'copy') return
      const { item, copy } = await window.shopfloor.library.publishLocalCopyBack(target.projectPath, target.copy.id)
      onSaved({ ...target, item, copy })
    }, 'It could not be published.')

  const label = KIND_LABEL[kind]

  return (
    <div className="flex max-w-3xl flex-col gap-4 p-6">
      {target.type === 'new' ? (
        <Input label={`${label} name`} value={name} onChange={(e) => setName(e.target.value)} />
      ) : (
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold text-text">{target.item.name}</h2>
            <p className="flex flex-wrap gap-x-3 text-sm text-text-muted">
              {target.type === 'item' ? `${label}, version ${target.item.version}` : `${label}, copy in ${target.projectName}, from version ${target.copy.originVersion}`}
              {target.type === 'copy' && target.copy.isDirty && <StateLabel state="needs-you">Changed here</StateLabel>}
            </p>
          </div>
          {target.type === 'copy' && (
            <Button size="sm" variant="outline" onClick={() => onOpen({ type: 'item', item: target.item })}>Library version</Button>
          )}
        </header>
      )}
      <Textarea className="min-h-[220px] resize-y" aria-label={`${label} text`} value={content} onChange={(e) => setContent(e.target.value)} />
      <div className="flex items-center gap-2">
        <Button size="sm" loading={saving} disabled={saving || !unsaved || content.trim() === '' || name.trim() === ''} onClick={() => void save()}>
          {target.type === 'new' ? 'Add to library' : 'Save'}
        </Button>
        {target.type === 'copy' && target.copy.isDirty && (
          <Button size="sm" variant="outline" disabled={saving || unsaved} onClick={() => void publish()}>Publish to library</Button>
        )}
        {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
      </div>
      {target.type === 'item' && (
        <ItemProjects
          key={target.item.version}
          item={target.item}
          onOpenCopy={({ projectName, projectPath }, copy) => onOpen({ type: 'copy', item: target.item, copy, projectName, projectPath })}
        />
      )}
      <WritingAssistant
        kind={kind}
        content={content}
        projectPath={target.type === 'copy' ? target.projectPath : undefined}
        onApply={setContent}
      />
    </div>
  )
}
