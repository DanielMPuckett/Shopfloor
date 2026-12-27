import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { X, Pencil, Plus } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'
import { LibraryItemEditor, type FreeformItemKind, type LibraryEditorTarget } from '@components/library/LibraryItemEditor'
import type { ConfigImportDraft, LibraryItem } from '@shared/ipc-types'

// M2-10: freeform-text kinds this page's editor entry point handles. Rules
// keep their own M1 authoring flow; tools aren't part of this ticket.
const FREEFORM_KINDS: FreeformItemKind[] = ['skill', 'prompt', 'persona']

// ---------------------------------------------------------------------------
// Config import review (M2-04). A minimal, functional panel — not the
// eventual Library screen's list/editor/writing-assistant layout from
// docs/DESIGN.md, just enough to review and commit parsed drafts. Follows
// this codebase's plain-panel convention (no cards/modals): a bordered list,
// a checkbox per row, skipped rows greyed out and unselectable.
// ---------------------------------------------------------------------------

type ImportSource = 'claude' | 'cursor'

interface DraftRow extends ConfigImportDraft {
  checked: boolean
}

function contentPreview(content: string): string {
  const oneLine = content.replace(/\s+/g, ' ').trim()
  return oneLine.length > 120 ? `${oneLine.slice(0, 120)}…` : oneLine
}

export function Library(): React.JSX.Element {
  const navigate = useNavigate()
  const [rows, setRows] = React.useState<DraftRow[]>([])
  const [loadingSource, setLoadingSource] = React.useState<ImportSource | null>(null)
  const [committing, setCommitting] = React.useState(false)

  // M2-10: skill/prompt/persona editor entry point. Global items only — see
  // `LibraryItemEditor.tsx`'s file header for why project-local copies
  // aren't reachable from this (project-less) route yet.
  const [items, setItems] = React.useState<LibraryItem[]>([])
  const [loadingItems, setLoadingItems] = React.useState(true)
  const [editorTarget, setEditorTarget] = React.useState<LibraryEditorTarget | null>(null)

  const loadItems = React.useCallback(async () => {
    setLoadingItems(true)
    try {
      const results = await Promise.all(FREEFORM_KINDS.map((kind) => window.shopfloor.library.listItems(kind)))
      setItems(results.flat())
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load library items')
    } finally {
      setLoadingItems(false)
    }
  }, [])

  React.useEffect(() => {
    void loadItems()
  }, [loadItems])

  async function runImport(source: ImportSource): Promise<void> {
    const dirPath = await window.shopfloor.library.pickImportDirectory()
    if (!dirPath) return

    setLoadingSource(source)
    try {
      const drafts =
        source === 'claude'
          ? await window.shopfloor.library.importClaudeDirectory(dirPath)
          : await window.shopfloor.library.importCursorDirectory(dirPath)

      if (drafts.length === 0) {
        toast.info(`Nothing to import from ${dirPath}`)
        return
      }

      setRows(prev => [...prev, ...drafts.map(draft => ({ ...draft, checked: !draft.skipped }))])
      const skippedCount = drafts.filter(draft => draft.skipped).length
      toast.success(
        `Found ${drafts.length} item${drafts.length === 1 ? '' : 's'}${
          skippedCount > 0 ? ` (${skippedCount} skipped)` : ''
        }`
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setLoadingSource(null)
    }
  }

  function toggleRow(index: number): void {
    setRows(prev =>
      prev.map((row, i) => (i === index && !row.skipped ? { ...row, checked: !row.checked } : row))
    )
  }

  async function commitChecked(): Promise<void> {
    const checkedRows = rows.filter(row => row.checked && !row.skipped)
    if (checkedRows.length === 0) return

    setCommitting(true)
    try {
      const result = await window.shopfloor.library.commitImport(
        checkedRows.map(row => ({ kind: row.kind, name: row.name, content: row.content }))
      )

      if (result.committed.length > 0) {
        toast.success(`Imported ${result.committed.length} item${result.committed.length === 1 ? '' : 's'}`)
      }
      if (result.failed.length > 0) {
        toast.error(
          `${result.failed.length} item${result.failed.length === 1 ? '' : 's'} failed to import`,
          { description: result.failed.map(f => `${f.name}: ${f.reason}`).join('; ') }
        )
      }

      // Remove committed rows from the review list; leave failed ones checked
      // so the developer can see and retry/adjust them.
      const committedNames = new Set(result.committed.map(c => `${c.kind}:${c.name}`))
      setRows(prev => prev.filter(row => !committedNames.has(`${row.kind}:${row.name}`)))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Commit failed')
    } finally {
      setCommitting(false)
    }
  }

  const checkedCount = rows.filter(row => row.checked && !row.skipped).length

  return (
    <div className="flex flex-col h-full">
      <div
        className="flex items-center justify-between shrink-0 border-b"
        style={{ padding: '0 20px', height: 48, borderColor: 'var(--color-border)' }}
      >
        <h1 className="text-sm font-semibold text-text">Library</h1>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center justify-center rounded-md transition-colors hover:bg-bg-subtle"
          style={{ width: 30, height: 30, color: 'var(--color-text-muted)' }}
          aria-label="Close library import"
        >
          <X size={15} />
        </button>
      </div>

      {/* M2-10: skills/prompts/personas — global items, create + view/edit entry point. */}
      <div className="border-b shrink-0" style={{ borderColor: 'var(--color-border)', maxHeight: 220, overflow: 'auto' }}>
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>
            Skills, prompts &amp; personas
          </h2>
          <div className="flex items-center gap-2">
            {FREEFORM_KINDS.map((kind) => (
              <Button
                key={kind}
                variant="secondary"
                size="sm"
                onClick={() => setEditorTarget({ source: 'create', kind })}
              >
                <Plus size={13} /> {kind}
              </Button>
            ))}
          </div>
        </div>
        {loadingItems ? (
          <p className="text-xs px-5 pb-4" style={{ color: 'var(--color-text-faint)' }}>
            Loading…
          </p>
        ) : items.length === 0 ? (
          <p className="text-xs px-5 pb-4" style={{ color: 'var(--color-text-faint)' }}>
            No skills, prompts, or personas yet — create one above.
          </p>
        ) : (
          <ul className="pb-2">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-5 py-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-text">{item.name}</span>
                    <span className="text-xs uppercase tracking-wide" style={{ color: 'var(--color-text-faint)' }}>
                      {item.kind} · v{item.version}
                    </span>
                  </div>
                  <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--color-text-muted)' }}>
                    {contentPreview(item.content)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditorTarget({ source: 'global', kind: item.kind as FreeformItemKind, itemId: item.id })}
                  className="inline-flex items-center justify-center rounded-md transition-colors hover:bg-bg-subtle"
                  style={{ width: 28, height: 28, color: 'var(--color-text-muted)' }}
                  aria-label={`View ${item.name}`}
                >
                  <Pencil size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="p-5 border-b shrink-0 flex items-center gap-3" style={{ borderColor: 'var(--color-border)' }}>
        <p className="text-xs flex-1" style={{ color: 'var(--color-text-muted)' }}>
          Import skills/agents from a <code>.claude/</code> directory, or rules from a Cursor rules
          directory. Nothing is added to the library until you review and confirm below.
        </p>
        <Button
          variant="secondary"
          size="sm"
          loading={loadingSource === 'claude'}
          disabled={loadingSource !== null}
          onClick={() => void runImport('claude')}
        >
          Import .claude directory…
        </Button>
        <Button
          variant="secondary"
          size="sm"
          loading={loadingSource === 'cursor'}
          disabled={loadingSource !== null}
          onClick={() => void runImport('cursor')}
        >
          Import Cursor rules…
        </Button>
      </div>

      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="flex-1 flex items-center justify-center h-full">
            <p className="text-sm" style={{ color: 'var(--color-text-faint)' }}>
              No drafts yet — import a directory above.
            </p>
          </div>
        ) : (
          <ul>
            {rows.map((row, index) => (
              <li
                key={`${row.kind}:${row.sourcePath}`}
                className="flex items-start gap-3 border-b px-5 py-3"
                style={{
                  borderColor: 'var(--color-border)',
                  opacity: row.skipped ? 0.5 : 1
                }}
              >
                <input
                  type="checkbox"
                  checked={row.checked}
                  disabled={row.skipped}
                  onChange={() => toggleRow(index)}
                  aria-label={`Include ${row.name}`}
                  className="mt-0.5"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-text">{row.name}</span>
                    <span
                      className="text-xs uppercase tracking-wide"
                      style={{ color: 'var(--color-text-faint)' }}
                    >
                      {row.kind}
                    </span>
                  </div>
                  {row.skipped ? (
                    <p className="text-xs mt-1" style={{ color: 'var(--color-error)' }}>
                      Skipped: {row.skipReason}
                    </p>
                  ) : (
                    <p className="text-xs mt-1 truncate" style={{ color: 'var(--color-text-muted)' }}>
                      {contentPreview(row.content)}
                    </p>
                  )}
                  <p className="text-xs mt-1 truncate" style={{ color: 'var(--color-text-faint)' }}>
                    {row.sourcePath}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {rows.length > 0 && (
        <div
          className="flex items-center justify-between shrink-0 border-t px-5 py-3"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
            {checkedCount} item{checkedCount === 1 ? '' : 's'} selected
          </p>
          <Button
            size="sm"
            loading={committing}
            disabled={checkedCount === 0 || committing}
            onClick={() => void commitChecked()}
          >
            Import selected
          </Button>
        </div>
      )}

      {editorTarget && (
        <div
          className="fixed inset-0 flex items-start justify-center overflow-auto"
          style={{ background: 'rgba(0,0,0,0.5)', zIndex: 50, paddingTop: 48 }}
        >
          <div className="rounded-md p-5" style={{ background: 'var(--color-bg)' }}>
            <LibraryItemEditor
              target={editorTarget}
              onClose={() => setEditorTarget(null)}
              onSaved={() => void loadItems()}
            />
          </div>
        </div>
      )}
    </div>
  )
}
