import * as React from 'react'
import { Plus, Upload } from 'lucide-react'
import { ResultBar } from '@components/tools/ResultBar'
import type { ToolScreenProps } from '@components/tools/screens'
import { ToolFrame } from '@components/tools/ToolFrame'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { StateLabel } from '@components/ui/StateLabel'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import type { CircuitItem } from '@shared/item-types'
import { copyOfRun, type OpenSchematic, type SchematicFile } from '@shared/schematics'
import { entryFromItem } from './Details'
import { SELECT, type Mode } from './SheetCanvas'
import { SchematicEditor } from './SchematicEditor'

/** The schematics of a project, and the editor for the one that is open. */
export function SchematicScreen({ project, opened }: ToolScreenProps): React.JSX.Element {
  const { schematics } = window.shopfloor
  const [files, setFiles] = React.useState<SchematicFile[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  /** With the copy of the run it is in, unless it is in the project itself. */
  const [open, setOpen] = React.useState<(OpenSchematic & { copy?: string }) | null>(null)
  const [naming, setNaming] = React.useState(false)
  const item = opened?.item
  const madeIn = opened?.from?.runId
  const sentFile = item?.type === 'circuit' ? (item.value as CircuitItem).file?.path : undefined
  /** What was sent here is ready to be put on the first schematic that opens. */
  const [start, setStart] = React.useState<Mode>(() => {
    if (item?.type === 'part') return { kind: 'place', entry: entryFromItem(item.value as Record<string, unknown>) }
    return item?.type === 'text' ? { kind: 'note', text: String(item.value) } : SELECT
  })

  const load = React.useCallback(async (): Promise<void> => {
    try {
      setFiles(await schematics.list(project.id))
    } catch (err) {
      setFiles([])
      setError(errorReason(err, 'The schematics could not be read.'))
    }
  }, [schematics, project.id])

  const show = React.useCallback(
    async (find: () => Promise<(OpenSchematic & { copy?: string }) | null>, failed: string): Promise<void> => {
      try {
        const found = await find()
        if (found == null) return
        setError(null)
        setOpen(found)
        void load()
      } catch (err) {
        setError(`${failed} ${errorReason(err, 'Please try again.')}`)
      }
    },
    [load]
  )
  React.useEffect(() => void load(), [load])
  React.useEffect(() => {
    if (sentFile == null) return
    void show(async () => {
      // While the run goes on, it has a copy with its own changes, and what a person changes there is part of the run
      const copy = madeIn != null ? copyOfRun(project.id, madeIn) : undefined
      const found = copy != null ? await schematics.open(copy, sentFile).catch(() => null) : null
      return found != null ? { ...found, copy } : schematics.open(project.id, sentFile)
    }, 'The schematic that was sent could not be opened.')
  }, [sentFile, madeIn, show, schematics, project.id])

  const openFile = (file: string): Promise<void> => show(() => schematics.open(project.id, file), 'It could not be opened.')
  const importKicad = (): Promise<void> =>
    show(async () => {
      const found = await schematics.importKicad(project.id)
      if (found == null) return null
      const missing = found.leftOut.map(({ what, count }) => `${what} (${count})`).join(', ')
      if (missing !== '') toast.info(`Imported “${found.design.name}”`, { description: `Not taken over: ${missing}` })
      return found
    }, 'It could not be imported.')

  const workingOn = opened != null ? { id: opened.name, type: opened.item.type, name: opened.name } : undefined
  const dialog = naming && (
    <NewSchematic
      onClose={() => setNaming(false)}
      onCreate={async (name) => {
        await show(() => schematics.create(project.id, name), 'It could not be made.')
        setNaming(false)
      }}
    />
  )
  if (open != null) {
    return (
      <>
        <SchematicEditor
          key={`${open.copy ?? ''} ${open.file}`}
          project={project}
          opened={open}
          workingOn={workingOn}
          start={start}
          files={files ?? []}
          problem={error}
          onStarted={() => setStart(SELECT)}
          onOpen={(file) => void openFile(file)}
          onNew={() => setNaming(true)}
          onImport={() => void importKicad()}
        />
        {dialog}
      </>
    )
  }
  return (
    <>
      <ToolFrame
        name="Schematic editor"
        lesson={{ toolId: 'schematic-editor', state: {} }}
        workingOn={workingOn}
        actions={
          <>
            <Button size="sm" variant="ghost" leftIcon={<Upload size={14} aria-hidden="true" />} onClick={() => void importKicad()}>Import from KiCad</Button>
            <Button size="sm" leftIcon={<Plus size={14} aria-hidden="true" />} onClick={() => setNaming(true)}>New schematic</Button>
          </>
        }
        result={
          error != null ? <ResultBar state="failed" reason={error} />
          : item?.type === 'circuit' && sentFile == null ? <ResultBar state="needs-you" reason="What was sent here is a list of connections without a drawing." />
          : start.kind === 'place' ? <ResultBar state="needs-you" reason={`Open the schematic that ${start.entry.name} goes on.`} />
          : start.kind === 'note' ? <ResultBar state="needs-you" reason="Open the schematic that the text goes on." />
          : undefined
        }
      >
        {files == null ? null : files.length === 0 ? (
          <p className="p-6 text-sm text-text-muted">No schematics yet</p>
        ) : (
          <ul aria-label="Schematics" className="divide-y divide-border border-b border-border">
            {files.map(({ file, name, problem }) => (
              <li key={file}>
                <button type="button" disabled={problem != null} className="flex w-full items-baseline gap-4 px-5 py-3 text-left text-sm -outline-offset-2 enabled:hover:bg-accent-subtle" onClick={() => void openFile(file)}>
                  <span className="font-semibold">{name}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-text-muted">{file}</span>
                  {problem != null && <StateLabel state="failed">{problem}</StateLabel>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </ToolFrame>
      {dialog}
    </>
  )
}

function NewSchematic({ onCreate, onClose }: { onCreate: (name: string) => Promise<void>; onClose: () => void }): React.JSX.Element {
  const [name, setName] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="sm" title="New schematic">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setBusy(true)
            void onCreate(name)
          }}
        >
          <Input label="Name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" className="self-end" disabled={name.trim() === '' || busy}>Create</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
