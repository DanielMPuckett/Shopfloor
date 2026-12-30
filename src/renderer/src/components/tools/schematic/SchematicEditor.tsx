import * as React from 'react'
import { Cable, ChevronDown, ChevronRight, FlipHorizontal2, Layers, Minus, Plus, Redo2, RotateCcwSquare, Scan, Spline, Tag, Trash2, Type, Undo2 } from 'lucide-react'
import { EntryEditor } from '@components/library/EntryEditor'
import { ToolLibrary } from '@components/library/ToolLibrary'
import type { SchematicLessonState } from '@components/tools/lessons/schematic'
import { ResultBar } from '@components/tools/ResultBar'
import { ToolFrame, type ToolFrameProps } from '@components/tools/ToolFrame'
import { Button } from '@components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { Hint } from '@components/ui/Hint'
import { IconButton } from '@components/ui/IconButton'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { useAutosave } from '@renderer/lib/use-autosave'
import { checkWiring, type Problem } from '@shared/circuit/check'
import { sheetUses, type CircuitDesign } from '@shared/circuit/design'
import { sheetSvg } from '@shared/circuit/svg'
import { mirror, remove, replacePart, stillThere, turnLeft, type Thing } from '@shared/circuit/edit'
import type { Project } from '@shared/ipc-types'
import { keep, type LibraryEntry } from '@shared/library/kinds'
import type { OpenSchematic, SchematicFile } from '@shared/schematics'
import { Details } from './Details'
import { PartsPanel } from './PartsPanel'
import { AddDialog } from './AddDialog'
import { BUS, SELECT, SheetCanvas, WIRE, type CanvasHandle, type Mode } from './SheetCanvas'
import { pngOf } from './png'
import { Problems } from './Problems'
import { useHistory } from '@renderer/lib/use-history'

export interface SchematicEditorProps {
  project: Project
  opened: OpenSchematic & { /** The copy of the project that a run works on, when it is in there. */ copy?: string }
  workingOn: ToolFrameProps['workingOn']
  /** What the first click does, when something was sent here. */
  start: Mode
  onStarted: () => void
  files: readonly SchematicFile[]
  problem: string | null
  onOpen: (file: string) => void
  onNew: () => void
  onImport: () => void
}

const KEYS: ReadonlyArray<[string, string]> = [
  ['Arrows', 'move the cursor, faster with Shift'],
  ['Enter', 'pick, place or connect'],
  ['N', 'next part, or next pin for a wire'],
  ['W', 'wire'],
  ['B', 'bus, one line for many wires'],
  ['L', 'label'],
  ['S', 'block, a sheet shown as one part'],
  ['T', 'text'],
  ['M', 'move'],
  ['R', 'turn'],
  ['X, Y', 'mirror'],
  ['Q', 'leave a pin open'],
  ['Delete', 'delete'],
  ['Ctrl+D', 'duplicate'],
  ['Ctrl+Z', 'undo'],
  ['+, −, 0', 'zoom, show all']
]

/** Stays the same while the person works on something else. */
const nameOf = ({ rule, path, at }: Problem): string => `${rule} ${path} ${at[0].join()}`
const counted = (n: number, what: string): string[] => (n === 0 ? [] : [`${n} ${what}${n === 1 ? '' : 's'}`])

/** One schematic, with the parts to place on the left and what is selected on the right. */
export function SchematicEditor({ project, opened, workingOn, start, onStarted, files, problem: importProblem, onOpen, onNew, onImport }: SchematicEditorProps): React.JSX.Element {
  const { schematics, toolLibrary } = window.shopfloor
  const { file, copy } = opened
  /** Where the file is: in the project, or in the copy that a run works on. */
  const folder = copy ?? project.id
  const history = useHistory(opened.design)
  const design = history.now
  const [path, setPath] = React.useState('')
  const uses = React.useMemo(() => sheetUses(design), [design])
  // An undo can take away the block that led here
  const use = uses.find((u) => u.path === path) ?? uses[0]
  const [chosen, setChosen] = React.useState<readonly Thing[]>([])
  const selection = React.useMemo(() => stillThere(design.sheets[use.sheet], chosen), [design, use, chosen])
  const [mode, setMode] = React.useState<Mode>(start)
  const [entries, setEntries] = React.useState<LibraryEntry[]>([])
  const [libraryError, setLibraryError] = React.useState<string | null>(null)
  const [showing, setShowing] = React.useState<'sheet' | 'library' | 'new-part' | LibraryEntry>('sheet')
  const [adding, setAdding] = React.useState<'label' | 'block' | 'note' | null>(null)
  const canvas = React.useRef<CanvasHandle>(null)

  // ---- The wiring check, which goes on while the person draws ----

  const [isChecking, setIsChecking] = React.useState(false)
  // Drawing goes first
  const settled = React.useDeferredValue(design)
  const problems = React.useMemo(() => (isChecking ? checkWiring(settled) : []), [isChecking, settled])
  const here = React.useMemo(() => problems.filter((p) => p.path === use.path), [problems, use])
  const [told, setTold] = React.useState<string | null>(null)
  const problem = problems.find((p) => nameOf(p) === told)

  React.useEffect(() => {
    // What was sent goes on this schematic, and not on the next one as well
    if (start !== SELECT) onStarted()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- The library ----

  const load = React.useCallback(async (): Promise<void> => {
    try {
      const { entries: found } = await toolLibrary.list('part', project.id)
      setEntries(found)
      setLibraryError(null)
    } catch (err) {
      setLibraryError(errorReason(err, 'The parts could not be read.'))
    }
  }, [toolLibrary, project.id])
  React.useEffect(() => void load(), [load])

  // ---- Saving ----

  const { state: saving, queue, flush } = useAutosave()
  /** The content of the file that this screen knows. */
  const mark = React.useRef(opened.mark)
  const saved = React.useRef(opened.design)
  const latest = React.useRef(design)
  latest.current = design
  const [conflict, setConflict] = React.useState(false)
  const { change, undo, redo } = history

  const save = React.useCallback(
    async (evenIfChanged = false): Promise<void> => {
      const now = latest.current
      const next = await schematics.save(folder, file, now, evenIfChanged ? undefined : mark.current)
      setConflict(next == null)
      if (next == null) return
      mark.current = next
      saved.current = now
    },
    [schematics, folder, file]
  )
  React.useEffect(() => {
    if (design !== saved.current && !conflict) queue(file, () => save())
  }, [design, conflict, queue, file, save])

  /** Takes over what the file has now. Undo brings back what was here. */
  const reload = React.useCallback(async (): Promise<void> => {
    try {
      const found = await schematics.open(folder, file)
      mark.current = found.mark
      saved.current = found.design
      setConflict(false)
      change(found.design)
    } catch (err) {
      toast.error('The file could not be read', { description: errorReason(err, 'Please try again.') })
    }
  }, [schematics, folder, file, change])

  React.useEffect(() => {
    // An agent or another program may have changed it in the meantime
    const look = async (): Promise<void> => {
      const now = await schematics.mark(folder, file).catch(() => mark.current)
      if (now === mark.current) return
      if (latest.current === saved.current && now != null) {
        await reload()
        toast.info('Someone changed this schematic. This is the new version.')
      } else setConflict(true)
    }
    const onFocus = (): void => void look()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [schematics, folder, file, reload])

  /** Leaves this schematic only once it is saved. */
  async function leave(then: () => void): Promise<void> {
    if (conflict) toast.error('Choose first which version of this schematic to keep')
    else if (await flush()) then()
  }

  // ---- What the panels do ----

  const place = (entry: Extract<Mode, { kind: 'place' }>['entry']): void => {
    setMode({ kind: 'place', entry })
    canvas.current?.focus()
  }
  const act = (next: CircuitDesign): void => {
    if (next !== design) change(next)
    canvas.current?.focus()
  }

  /** A part of an imported schematic, so that it can be changed and used in others. */
  async function keepPart(id: string): Promise<void> {
    const { name, value } = latest.current.library.part[id]
    try {
      const made = await toolLibrary.create(project.id, 'project', { kind: 'part', name, value })
      change(replacePart(latest.current, id, keep(made)))
      await load()
      toast.success(`Added “${name}” to the parts of this project`)
    } catch (err) {
      toast.error('The part could not be added', { description: errorReason(err, 'Please try again.') })
    }
  }

  if (showing === 'library') {
    return (
      <ToolLibrary
        kind="part"
        projectId={project.id}
        actions={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setShowing('sheet')
              void load()
              // Designs can be updated from there
              void schematics.mark(folder, file).then((now) => (now !== mark.current ? reload() : undefined), () => undefined)
            }}
          >
            Back to the schematic
          </Button>
        }
      />
    )
  }
  if (showing !== 'sheet') {
    const entry = showing === 'new-part' ? null : showing
    return (
      <EntryEditor
        kind="part"
        places={['project', 'user']}
        entry={entry != null && entry.place !== 'built-in' ? { name: entry.name, value: entry.value, place: entry.place } : undefined}
        onClose={() => setShowing('sheet')}
        onSave={async ({ name, value, place: to }) => {
          const next = entry == null ? await toolLibrary.create(project.id, to, { kind: 'part', name, value }) : await toolLibrary.change(project.id, { ...entry, name, value })
          await load()
          setShowing('sheet')
          // A new part is made to be used
          if (entry == null) setMode({ kind: 'place', entry: keep(next) })
        }}
      />
    )
  }

  const go = (to: string): void => {
    setPath(to)
    setChosen([])
    setMode(SELECT)
    canvas.current?.focus()
  }
  const explain = (next: Problem): void => {
    if (next.path !== use.path) go(next.path)
    setMode(SELECT)
    setChosen([])
    setTold(nameOf(next))
    // Another sheet has to be drawn first
    setTimeout(() => canvas.current?.goTo(next.at[0]), 0)
  }
  const step = (by: 1 | -1): void => {
    const now = problem != null ? problems.indexOf(problem) : by > 0 ? -1 : 0
    explain(problems[(now + by + problems.length) % problems.length])
  }
  async function send(form: 'pdf' | 'png' | 'svg' | 'kicad' | 'netlist'): Promise<void> {
    try {
      const made = await schematics.exportFile(project.id, file, design, form === 'png' ? { png: await pngOf(sheetSvg(design, use)) } : form, use.path)
      if (made == null) return
      const missing = made.missing.length > 0 ? `These letters show as “?”: ${made.missing.join(' ')}. The pictures have them.` : undefined
      toast[missing != null ? 'warning' : 'success']('Exported', { description: missing ?? made.path })
    } catch (err) {
      toast.error('It could not be exported', { description: errorReason(err, 'Please try again.') })
    }
  }
  const errors = problems.filter((p) => p.severity === 'error').length
  /** The sheets that led here, from the first one. */
  const way = use.path === '' ? [] : [uses[0], ...use.path.split('/').flatMap((_, i, ids) => uses.find((u) => u.path === ids.slice(0, i + 1).join('/')) ?? [])]
  const hasSelection = selection.length > 0 && mode.kind === 'select'
  // In the toolbar, because the drawing must not jump away under the mouse
  const asked = {
    select: null,
    label: mode.kind === 'label' ? `Choose a place for ${mode.label.name}` : null,
    block: mode.kind === 'block' ? `Choose a place for ${mode.name}` : null,
    place: mode.kind === 'place' ? `Choose a place for ${mode.entry.name}` : null, note: 'Choose a place for the text', wire: mode.kind === 'wire' && mode.corners.length === 0 ? 'Choose where the wire begins' : 'Choose where the wire goes', move: 'Choose where it goes'
  }[mode.kind]
  const others = files.filter((f) => f.file !== file && f.problem == null)
  return (
    <ToolFrame
      name="Schematic editor"
      lesson={{ toolId: 'schematic-editor', state: { design: settled, ...(isChecking ? { problems } : {}) } satisfies SchematicLessonState }}
      workingOn={workingOn}
      sideLabel="Parts library"
      detailsLabel="Details"
      actions={
        <>
          <span role="status" className="text-xs text-text-muted">{conflict || saving.kind === 'failed' ? '' : saving.kind === 'saving' ? 'Saving' : 'Saved'}{copy != null && ' in the copy of the run'}</span>
          <Button size="sm" variant="secondary" onClick={() => { setIsChecking(true); setTold(null); setChosen([]) }}>Check wiring</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" rightIcon={<ChevronDown size={14} aria-hidden="true" />}>Export</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void send('pdf')}>PDF of all sheets</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void send('png')}>Picture of this sheet, PNG</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void send('svg')}>Picture of this sheet, SVG</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void send('kicad')}>KiCad project</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void send('netlist')}>KiCad netlist</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" rightIcon={<ChevronDown size={14} aria-hidden="true" />}>{design.name}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-96 overflow-auto">
              <DropdownMenuItem onSelect={() => void leave(onNew)}>New schematic</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void leave(onImport)}>Import from KiCad</DropdownMenuItem>
              {others.length > 0 && <DropdownMenuSeparator />}
              {others.map((other) => <DropdownMenuItem key={other.file} onSelect={() => void leave(() => onOpen(other.file))}>{other.name}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
      result={
        conflict ? (
          <ResultBar state="needs-you" reason="This schematic was changed outside of this screen.">
            <Button size="sm" variant="secondary" onClick={() => void save(true).catch((err: unknown) => toast.error('It could not be saved', { description: errorReason(err, 'Please try again.') }))}>Keep mine</Button>
            <Button size="sm" onClick={() => void reload()}>Take the other</Button>
          </ResultBar>
        ) : saving.kind === 'failed' ? (
          <ResultBar state="failed" reason={`Not saved: ${saving.reason}`}><Button size="sm" onClick={() => void flush()}>Try again</Button></ResultBar>
        ) : importProblem != null ? (
          <ResultBar state="failed" reason={importProblem} />
        ) : isChecking ? (
          <ResultBar state={errors > 0 ? 'failed' : problems.length > 0 ? 'needs-you' : 'done'} reason={problems.length === 0 ? 'No problems in the wiring' : `${[...counted(errors, 'error'), ...counted(problems.length - errors, 'warning')].join(' and ')} in the wiring`}>
            {problems.length > 0 && (
              <>
                {problem != null && <span className="tabular-nums text-text-muted">{problems.indexOf(problem) + 1} of {problems.length}</span>}
                <Button size="sm" variant="secondary" onClick={() => step(-1)}>Previous</Button>
                <Button size="sm" variant="secondary" onClick={() => step(1)}>Next</Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={() => { setIsChecking(false); setTold(null) }}>Close</Button>
          </ResultBar>
        ) : undefined
      }
      side={<PartsPanel entries={entries} error={libraryError} placing={mode.kind === 'place' ? mode.entry.id : undefined} onPlace={place} onNew={() => setShowing('new-part')} onLibrary={() => void leave(() => setShowing('library'))} />}
      details={
        isChecking && selection.length === 0 ? (
          <Problems design={design} uses={uses} problems={problems} problem={problem} onProblem={explain} onChange={change} />
        ) : (
          <Details
            projectId={project.id}
            file={file}
            design={design}
            use={use}
            selection={selection}
            entries={entries}
            onChange={change}
            onSelect={(thing) => {
              setChosen([thing])
              canvas.current?.show(thing)
            }}
            uses={uses}
            onSheet={go}
            onWire={(pin) => canvas.current?.wireFrom(pin)}
            onEditPart={setShowing}
            onKeepPart={(id) => void keepPart(id)}
          />
        )
      }
    >
      <div className="flex h-full flex-col">
        <div role="toolbar" aria-label="Drawing" className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-3 py-1">
          <IconButton icon={Spline} label="Wire" aria-pressed={mode.kind === 'wire' && mode.isBus !== true} onClick={() => { setMode(mode.kind === 'wire' ? SELECT : WIRE); canvas.current?.focus() }} />
          <IconButton icon={Cable} label="Bus" aria-pressed={mode.kind === 'wire' && mode.isBus === true} onClick={() => { setMode(mode.kind === 'wire' ? SELECT : BUS); canvas.current?.focus() }} />
          <IconButton icon={Tag} label="Label" onClick={() => setAdding('label')} />
          <IconButton icon={Layers} label="Block" onClick={() => setAdding('block')} />
          <IconButton icon={Type} label="Text" onClick={() => setAdding('note')} />
          <span className="mx-1 h-5 border-l border-border" />
          <IconButton icon={RotateCcwSquare} label="Turn" disabled={!hasSelection} onClick={() => act(turnLeft(design, use.sheet, selection))} />
          <IconButton icon={FlipHorizontal2} label="Mirror" disabled={!hasSelection} onClick={() => act(mirror(design, use.sheet, selection, 'y'))} />
          <IconButton icon={Trash2} label="Delete" disabled={!hasSelection} onClick={() => act(remove(design, use.sheet, selection))} />
          <span className="mx-1 h-5 border-l border-border" />
          <IconButton icon={Undo2} label="Undo" disabled={!history.canUndo} onClick={undo} />
          <IconButton icon={Redo2} label="Redo" disabled={!history.canRedo} onClick={redo} />
          {/* It keeps this room, so that a narrow toolbar has two rows from the start */}
          <span className="flex min-w-60 flex-1 items-center justify-center gap-3 text-sm">
            {asked != null && (
              <>
                <span role="status" className="truncate">{asked}</span>
                <Button size="sm" variant="ghost" onClick={() => setMode(SELECT)}>Cancel</Button>
              </>
            )}
          </span>
          <IconButton icon={Minus} label="Zoom out" onClick={() => canvas.current?.zoom(0.8)} />
          <IconButton icon={Plus} label="Zoom in" onClick={() => canvas.current?.zoom(1.25)} />
          <IconButton icon={Scan} label="Show all" onClick={() => canvas.current?.fit()} />
          <Hint label="keys">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              {KEYS.map(([key, what]) => (
                <React.Fragment key={key}>
                  <dt className="font-semibold">{key}</dt>
                  <dd>{what}</dd>
                </React.Fragment>
              ))}
            </dl>
          </Hint>
        </div>
        {way.length > 0 && (
          <nav aria-label="Sheets that lead here" className="flex shrink-0 flex-wrap items-center border-b border-border px-3 py-1 text-xs">
            {way.map((u, i) => (
              <React.Fragment key={u.path}>
                {i > 0 && <ChevronRight size={14} className="text-text-muted" aria-hidden="true" />}
                <button type="button" aria-current={u.path === use.path ? 'page' : undefined} className="rounded-md px-2 py-1 text-text-muted hover:bg-accent-subtle hover:text-text aria-[current]:font-semibold aria-[current]:text-text" onClick={() => go(u.path)}>
                  {u.names[u.names.length - 1] ?? design.sheets[u.sheet].name}
                </button>
              </React.Fragment>
            ))}
          </nav>
        )}
        <div className="min-h-0 flex-1">
          <SheetCanvas onOpenBlock={(id) => go(use.path === '' ? id : `${use.path}/${id}`)} onAdd={setAdding} ref={canvas} design={design} use={use} selection={selection} problems={here} problem={problem != null && here.includes(problem) ? problem : undefined} mode={mode} onMode={setMode} onSelect={setChosen} onChange={change} onUndo={undo} onRedo={redo} />
        </div>
      </div>
      {adding != null && (
        <AddDialog
          what={adding}
          design={design}
          use={use}
          onClose={() => setAdding(null)}
          onAdd={(next) => {
            setAdding(null)
            setMode(next)
            // The dialog gives the focus back first
            setTimeout(() => canvas.current?.focus(), 50)
          }}
        />
      )}
    </ToolFrame>
  )
}
