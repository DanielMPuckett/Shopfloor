import * as React from 'react'
import { Plus, Upload } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { LIBRARY_KINDS } from '@shared/library/kinds'
import type { ConfigImportDraft, LibraryItem, LibraryItemKind } from '@shared/ipc-types'
import { ImportReview } from '@components/library/ImportReview'
import { KIND_LABEL, LibraryItemEditor, type LibraryTarget } from '@components/library/LibraryItemEditor'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'

/** What a project gets its own copy of (ADR-012), in the order the list shows it. */
const KINDS = ['skill', 'prompt', 'persona', 'rule'] as const satisfies LibraryItemKind[]

function targetKey(target: LibraryTarget): string {
  if (target.type === 'new') return `new:${target.kind}`
  const { item } = target
  return target.type === 'item' ? `${item.id}:${item.version}` : `${target.copy.id}:${target.copy.updatedAt}`
}

export function Library(): React.JSX.Element {
  const navigate = useNavigate()
  const [items, setItems] = React.useState<LibraryItem[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [target, setTarget] = React.useState<LibraryTarget | null>(null)
  const [drafts, setDrafts] = React.useState<ConfigImportDraft[]>([])
  const [unsaved, setUnsaved] = React.useState(false)
  const [leavingFor, setLeavingFor] = React.useState<(() => void) | null>(null)

  const load = React.useCallback(async (): Promise<void> => {
    try {
      setItems(await window.shopfloor.library.listItems())
    } catch (err) {
      setError(errorReason(err, 'The library could not be read.'))
    }
  }, [])
  React.useEffect(() => void load(), [load])

  /** Goes on, or first asks when something was typed and not saved. */
  function leave(go: () => void): void {
    if (unsaved) setLeavingFor(() => go)
    else go()
  }
  const open = (next: LibraryTarget): void => leave(() => { setDrafts([]); setTarget(next) })

  async function importFrom(read: (dirPath: string) => Promise<ConfigImportDraft[]>): Promise<void> {
    try {
      const dirPath = await window.shopfloor.library.pickImportDirectory()
      if (dirPath == null) return
      const found = await read(dirPath)
      if (found.length === 0) toast.info(`Nothing to import in ${dirPath}`)
      else setDrafts(found)
    } catch (err) {
      toast.error(errorReason(err, 'The folder could not be read.'))
    }
  }

  const { library } = window.shopfloor
  const openId = target == null || target.type === 'new' || drafts.length > 0 ? null : target.item.id

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-border px-6 py-3">
        <h1 className="flex-1 text-base font-bold text-text">Library</h1>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" leftIcon={<Upload size={14} />}>Import</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => leave(() => void importFrom(library.importClaudeDirectory))}>From a .claude folder</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => leave(() => void importFrom(library.importCursorDirectory))}>From Cursor rules</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" leftIcon={<Plus size={14} />}>New</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {/* A step can't use a rule yet, so those only come from an import */}
            {KINDS.filter((kind) => kind !== 'rule').map((kind) => (
              <DropdownMenuItem key={kind} onSelect={() => open({ type: 'new', kind })}>{KIND_LABEL[kind]}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Library items" className="w-64 shrink-0 overflow-y-auto border-r border-border py-3 text-sm">
          {error != null && <p role="alert" className="px-6 text-error">{error}</p>}
          {items?.length === 0 && <p className="px-6 text-text-muted">Nothing here yet.</p>}
          {KINDS.map((kind) => {
            const ofKind = (items ?? []).filter((i) => i.kind === kind)
            if (ofKind.length === 0) return null
            return (
              <section key={kind} aria-label={`${KIND_LABEL[kind]}s`} className="mb-3">
                <h2 className="px-6 py-1 text-xs font-medium text-text-muted">{KIND_LABEL[kind]}s</h2>
                {ofKind.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={item.id === openId ? 'true' : undefined}
                    onClick={() => open({ type: 'item', item })}
                    className={cn('block w-full truncate px-6 py-1.5 text-left text-text hover:bg-bg-raised', item.id === openId && 'bg-bg-raised')}
                  >
                    {item.name}
                  </button>
                ))}
              </section>
            )
          })}
          <section aria-label="For tools" className="mb-3">
            <h2 className="px-6 py-1 text-xs font-medium text-text-muted">For tools</h2>
            {Object.values(LIBRARY_KINDS).map(({ id, plural }) => (
              <button key={id} type="button" onClick={() => leave(() => void navigate(`/library/${id}`))} className="block w-full truncate px-6 py-1.5 text-left capitalize text-text hover:bg-bg-raised">
                {plural}
              </button>
            ))}
          </section>
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto">
          {drafts.length > 0 ? (
            <ImportReview
              drafts={drafts}
              onCancel={() => setDrafts([])}
              onImported={(left) => {
                setDrafts(left)
                void load()
              }}
            />
          ) : (
            target != null && (
              <LibraryItemEditor
                key={targetKey(target)}
                target={target}
                onOpen={open}
                onSaved={(next) => {
                  setTarget(next)
                  void load()
                }}
                onUnsaved={setUnsaved}
              />
            )
          )}
        </div>
      </div>
      {leavingFor != null && (
        <Dialog open onOpenChange={() => setLeavingFor(null)}>
          <DialogContent
            size="sm"
            title="Leave without saving?"
            footer={
              <Button
                variant="destructive"
                onClick={() => {
                  setLeavingFor(null)
                  leavingFor()
                }}
              >
                Discard changes
              </Button>
            }
          >
            <p className="text-sm text-text-muted">What you typed is not saved.</p>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
