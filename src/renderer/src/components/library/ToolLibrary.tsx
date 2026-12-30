import * as React from 'react'
import { Copy, Download, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { LIBRARY_KINDS, type EntryRef, type ForeignEntries, type LibraryContents, type LibraryEntry, type LibraryKindId, type LibraryUse, type OwnPlace, type UsesFound } from '@shared/library/kinds'
import { ResultBar } from '@components/tools/ResultBar'
import { ToolFrame } from '@components/tools/ToolFrame'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { Input } from '@components/ui/Input'
import { StateLabel } from '@components/ui/StateLabel'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'
import { useAppStore } from '@stores/appStore'
import { ChooseEntries } from './ChooseEntries'
import { EntryEditor, PLACE_LABEL } from './EntryEditor'
import { entryView } from './entryViews'
import { UpdateDesigns } from './UpdateDesigns'

const refOf = ({ kind, id, place }: LibraryEntry): EntryRef => ({ kind, id, place })
const isSame = (a: EntryRef | null, b: EntryRef): boolean => a?.id === b.id && a.place === b.place

export interface ToolLibraryProps {
  kind: LibraryKindId
  /** The project whose own library is shown too. */
  projectId?: string
  /** More for the header, such as a way back to the tool. */
  actions?: React.ReactNode
}

/** What a tool's user can choose from and add to. Every tool with a library has this screen. */
export function ToolLibrary({ kind: kindId, projectId, actions }: ToolLibraryProps): React.JSX.Element {
  const kind = LIBRARY_KINDS[kindId]
  const { toolLibrary } = window.shopfloor
  const projects = useAppStore((s) => s.projects)
  const [contents, setContents] = React.useState<LibraryContents | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [open, setOpen] = React.useState<EntryRef | null>(null)
  const [editing, setEditing] = React.useState<LibraryEntry | 'new' | null>(null)
  const [found, setFound] = React.useState<UsesFound | null>(null)
  const [asking, setAsking] = React.useState<{ about: 'update' | 'delete'; found: UsesFound } | null>(null)

  const [choosing, setChoosing] = React.useState<{ found: ForeignEntries; place: OwnPlace } | null>(null)

  const load = React.useCallback(async (): Promise<void> => {
    try {
      setContents(await toolLibrary.list(kindId, projectId))
      setError(null)
    } catch (err) {
      setError(errorReason(err, 'The library could not be read.'))
    }
  }, [toolLibrary, kindId, projectId])
  React.useEffect(() => void load(), [load])

  const entry = contents?.entries.find((e) => isSame(open, e)) ?? null
  React.useEffect(() => {
    let left = false
    setFound(null)
    if (entry != null && entry.place !== 'built-in') {
      toolLibrary.findUses(projectId, refOf(entry)).then(
        (uses) => !left && setFound(uses),
        (err: unknown) => !left && toast.error('Could not look up where it is used', { description: errorReason(err, 'Please try again.') })
      )
    }
    return () => {
      left = true
    }
  }, [toolLibrary, projectId, entry])

  const places: OwnPlace[] = projectId != null ? ['project', 'user'] : ['user']
  const nameOf = ({ project, file }: LibraryUse): string => `${projects.find((p) => p.path === project)?.name ?? project}: ${file}`

  /** Does one thing with the library and shows what came of it. */
  async function act(run: () => Promise<LibraryEntry | null | undefined>, failed: string): Promise<void> {
    try {
      const next = await run()
      await load()
      if (next != null) setOpen(refOf(next))
    } catch (err) {
      toast.error(failed, { description: errorReason(err, 'Please try again.') })
    }
  }

  const remove = (target: LibraryEntry, evenIfUsed?: boolean): Promise<void> =>
    act(async () => {
      const inUse = await toolLibrary.delete(projectId, refOf(target), evenIfUsed)
      // Something began to use it while the question was open
      if (inUse != null) {
        setAsking({ about: 'delete', found: inUse })
        return null
      }
      setAsking(null)
      setOpen(null)
      toast.success(`Deleted “${target.name}”`)
      return null
    }, 'Could not delete it')

  if (editing != null) {
    return (
      <EntryEditor
        kind={kindId}
        places={places}
        entry={editing === 'new' || editing.place === 'built-in' ? undefined : { name: editing.name, value: editing.value, place: editing.place }}
        onClose={() => setEditing(null)}
        onSave={async ({ name, value, place }) => {
          const saved = editing === 'new' ? await toolLibrary.create(projectId, place, { kind: kindId, name, value }) : await toolLibrary.change(projectId, { ...editing, name, value })
          setEditing(null)
          setOpen(refOf(saved))
          await load()
          if (editing === 'new' || saved.draft != null) return
          const uses = await toolLibrary.findUses(projectId, refOf(saved)).catch(() => null)
          if (uses?.uses.some((use) => use.differs != null)) setAsking({ about: 'update', found: uses })
        }}
      />
    )
  }

  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (contents?.entries ?? []).filter((e) => {
    const text = `${e.name} ${JSON.stringify(e.value)}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const groups = [
    { label: 'Needs your review', entries: shown.filter((e) => e.draft != null) },
    ...(['project', 'user', 'built-in'] as const).map((place) => ({ label: PLACE_LABEL[place], entries: shown.filter((e) => e.place === place && e.draft == null) }))
  ]
  const { Preview } = entryView(kindId)
  const plural = kind.plural.charAt(0).toUpperCase() + kind.plural.slice(1)
  const behind = found?.uses.filter((use) => use.differs != null) ?? []

  return (
    <>
      <ToolFrame
        name={plural}
        canvas={entry != null}
        actions={
          <>
            {actions}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" leftIcon={<Upload size={14} />}>Import</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {places.map((place) => (
                  <DropdownMenuItem key={place} onSelect={() =>
                      void act(async () => {
                        const got = await toolLibrary.importFile(projectId, kindId, place)
                        if (got == null || !('entries' in got)) return got
                        setChoosing({ found: got, place })
                        return null
                      }, 'Could not import it')
                    }>
                    To {PLACE_LABEL[place].toLowerCase()}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setEditing('new')}>New {kind.name}</Button>
          </>
        }
        result={
          entry?.draft != null && (
            <ResultBar state="needs-you" reason={`${entry.draft.madeBy} made this draft. No design can use it until you approve it.`}>
              <Button size="sm" onClick={() => void act(() => toolLibrary.approve(projectId, entry), 'Could not approve it')}>Approve</Button>
            </ResultBar>
          )
        }
        sideLabel={plural}
        side={
          <div className="flex flex-col gap-3 py-3">
            <div className="px-3">
              <Input type="search" aria-label={`Search ${kind.plural}`} placeholder="Search" leftIcon={<Search size={14} />} value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
            </div>
            {error != null && <p role="alert" className="px-4 text-sm text-error">{error}</p>}
            {contents != null && shown.length === 0 && <p className="px-4 text-sm text-text-muted">Nothing found.</p>}
            {groups.filter((group) => group.entries.length > 0).map((group) => (
              <section key={group.label} aria-label={group.label}>
                <h2 className="px-4 py-1 text-xs font-medium text-text-muted">{group.label}</h2>
                {group.entries.map((e) => (
                  <button
                    key={`${e.place} ${e.id}`}
                    type="button"
                    aria-current={isSame(open, e) ? 'true' : undefined}
                    onClick={() => setOpen(refOf(e))}
                    className={cn('block w-full truncate px-4 py-1.5 text-left text-sm text-text hover:bg-bg-raised', isSame(open, e) && 'bg-bg-raised')}
                  >
                    {e.name}
                  </button>
                ))}
              </section>
            ))}
            {contents != null && contents.problems.length > 0 && (
              <section aria-label="Files that can't be read" className="flex flex-col gap-2 px-4 text-xs">
                <StateLabel state="failed">Can’t be read</StateLabel>
                {contents.problems.map(({ file, problem }) => (
                  <p key={file} className="break-words text-text-muted">{file}: {problem}</p>
                ))}
              </section>
            )}
          </div>
        }
        details={
          entry != null && (
            <div className="flex flex-col gap-4 p-4 text-sm">
              <div>
                <h2 className="text-base font-semibold">{entry.name}</h2>
                <p className="text-text-muted">{PLACE_LABEL[entry.place]}, version {entry.version}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {entry.place !== 'built-in' && <Button size="sm" variant="secondary" leftIcon={<Pencil size={14} />} onClick={() => setEditing(entry)}>Edit</Button>}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="secondary" leftIcon={<Copy size={14} />}>Copy</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {places.map((place) => (
                      <DropdownMenuItem key={place} onSelect={() => void act(() => toolLibrary.copy(projectId, refOf(entry), place), 'Could not copy it')}>To {PLACE_LABEL[place].toLowerCase()}</DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Download size={14} />}
                  onClick={() =>
                    void act(async () => {
                      const path = await toolLibrary.exportFile(projectId, refOf(entry))
                      if (path != null) toast.success(`Saved ${path}`)
                      return null
                    }, 'Could not export it')
                  }
                >
                  Export
                </Button>
                {entry.place !== 'built-in' && (
                  <Button size="sm" variant="secondary" leftIcon={<Trash2 size={14} />} onClick={() =>
                      void act(async () => {
                        setAsking({ about: 'delete', found: await toolLibrary.findUses(projectId, refOf(entry)) })
                        return null
                      }, 'Could not look up where it is used')
                    }>Delete</Button>
                )}
              </div>
              {found != null && found.uses.length > 0 && (
                <section aria-label="Used in" className="flex flex-col gap-2 border-t border-border pt-4">
                  <h3 className="font-medium">Used in</h3>
                  <ul className="flex flex-col gap-2">
                    {found.uses.map((use) => (
                      <li key={`${use.project} ${use.file}`} className="flex flex-col">
                        <span className="break-words">{nameOf(use)}</span>
                        {use.differs != null ? <StateLabel state="needs-you">Keeps version {use.version}</StateLabel> : <StateLabel state="done">Up to date</StateLabel>}
                      </li>
                    ))}
                  </ul>
                  {behind.length > 0 && entry.draft == null && (
                    <Button size="sm" variant="secondary" className="self-start" onClick={() => setAsking({ about: 'update', found })}>See changes</Button>
                  )}
                </section>
              )}
            </div>
          )
        }
      >
        {entry != null ? <Preview name={entry.name} value={entry.value} /> : <p className="p-6 text-sm text-text-muted">Choose a {kind.name} to see it.</p>}
      </ToolFrame>
      {choosing != null && (
        <ChooseEntries
          kind={kindId}
          found={choosing.found}
          onClose={() => setChoosing(null)}
          onAdd={async (chosen) => {
            let last: LibraryEntry | null = null
            for (const one of chosen) last = await toolLibrary.create(projectId, choosing.place, one)
            setChoosing(null)
            await load()
            if (last != null) setOpen(refOf(last))
            toast.success(chosen.length === 1 ? `Added “${chosen[0].name}”` : `Added ${chosen.length} ${kind.plural}`)
          }}
        />
      )}
      {asking?.about === 'update' && entry != null && (
        <UpdateDesigns
          entry={entry}
          found={asking.found}
          projectId={projectId}
          nameOf={nameOf}
          onClose={() => setAsking(null)}
          onUpdated={() => {
            setAsking(null)
            toast.success('Designs updated')
            void load()
          }}
        />
      )}
      {asking?.about === 'delete' && entry != null && (
        <DeleteEntry entry={entry} found={asking.found} nameOf={nameOf} onClose={() => setAsking(null)} onDelete={(evenIfUsed) => void remove(entry, evenIfUsed)} />
      )}
    </>
  )
}

function DeleteEntry({ entry, found, nameOf, onDelete, onClose }: { entry: LibraryEntry; found: UsesFound; nameOf: (use: LibraryUse) => string; onDelete: (evenIfUsed: boolean) => void; onClose: () => void }): React.JSX.Element {
  const unread = found.unread.map((u) => `${nameOf({ project: u.project, file: u.file ?? 'all designs', version: 0 })}`)
  const inUse = found.uses.length > 0 || unread.length > 0
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="sm" title={`Delete “${entry.name}”?`} footer={<Button variant="destructive" onClick={() => onDelete(inUse)}>{inUse ? 'Delete anyway' : 'Delete'}</Button>}>
        <div className="flex flex-col gap-3 text-sm">
          {found.uses.length > 0 && (
            <>
              <p>These designs use it. They keep the copy they have:</p>
              <ul className="list-disc pl-5">{found.uses.map((use) => <li key={`${use.project} ${use.file}`}>{nameOf(use)}</li>)}</ul>
            </>
          )}
          {unread.length > 0 && (
            <>
              <p>These could not be read, and may use it too:</p>
              <ul className="list-disc pl-5">{unread.map((name) => <li key={name}>{name}</li>)}</ul>
            </>
          )}
          {!inUse && <p className="text-text-muted">No design uses it.</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
