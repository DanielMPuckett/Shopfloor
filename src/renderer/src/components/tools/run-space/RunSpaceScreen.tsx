import * as React from 'react'
import { Play, Square } from 'lucide-react'
import { itemTypeInfo } from '@components/items/itemTypes'
import { SendItem } from '@components/tools/SendItem'
import { ResultBar } from '@components/tools/ResultBar'
import { ToolFrame } from '@components/tools/ToolFrame'
import type { ToolScreenProps } from '@components/tools/screens'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { StateLabel, type WorkState } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { plainOutput } from '@renderer/lib/plain-output'
import { relativeTime } from '@renderer/lib/relative-time'
import { cn } from '@renderer/lib/utils'
import type { FileLink } from '@shared/item-types'
import type { PortItem } from '@shared/pipeline-types'
import { howItEnded, type Allowance, type RunSpaceLimits, type RunSpaceRecord, type RunSpaceState, type RunSpaceSummary } from '@shared/run-space'
import { Attempts } from './Attempts'
import { LimitsForm } from './LimitsForm'
import { Snapshots } from './Snapshots'

const TOOL_ID = 'isolated-run-space'
const KEPT_OUTPUT = 200_000

/** What the lesson's steps look at. */
export interface RunSpaceLessonState {
  limits: RunSpaceLimits | null
  record: RunSpaceRecord | null
  snapshots: number
}

const stateOf = ({ passed, stoppedBy }: Pick<RunSpaceSummary, 'passed' | 'stoppedBy'>): WorkState => (passed ? 'done' : stoppedBy === 'person' ? 'waiting' : 'failed')
const shortEnd = ({ passed, stoppedBy, tried, exitCode }: RunSpaceSummary): string =>
  passed ? 'Passed' : stoppedBy != null ? 'Stopped' : tried > 0 ? `${tried} blocked` : `Code ${exitCode ?? 'none'}`

/** A file that was sent here is most often what the person wants to run. */
function commandFor(item: PortItem | undefined): string {
  if (item == null) return ''
  const { file, files } = (item.value ?? {}) as { file?: FileLink; files?: Array<{ path: string }> }
  const path = item.type === 'binary' ? (file?.in === 'data' ? `.shopfloor/files/${file.path}` : file?.path) : item.type === 'project-files' && files?.length === 1 ? files[0].path : undefined
  if (path == null) return ''
  return /^[\w./-]+$/.test(path) ? `./${path}` : `"./${path}"`
}

/** Runs a command that can reach only what the limits allow. */
export function RunSpaceScreen({ project, opened }: ToolScreenProps): React.JSX.Element {
  const api = window.shopfloor.runSpace
  const [space, setSpace] = React.useState<RunSpaceState | null>(null)
  const [record, setRecord] = React.useState<RunSpaceRecord | null>(null)
  const [running, setRunning] = React.useState<{ command: string; output: string; stopping?: boolean } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [command, setCommand] = React.useState(() => commandFor(opened?.item))
  const [reset, setReset] = React.useState(false)
  const [unsaved, setUnsaved] = React.useState(false)
  const [settingUp, setSettingUp] = React.useState(false)
  const log = React.useRef<HTMLPreElement>(null)

  const refresh = React.useCallback(async (): Promise<RunSpaceState | null> => {
    try {
      const state = await api.get(project.id)
      setSpace(state)
      return state
    } catch (err) {
      setError(errorReason(err, 'The run space could not be opened.'))
      return null
    }
  }, [api, project.id])

  const show = React.useCallback(async (id: string): Promise<void> => {
    setError(null)
    try {
      setRecord(await api.record(project.id, id))
    } catch (err) {
      setError(errorReason(err, 'The record of this run could not be read.'))
    }
  }, [api, project.id])

  React.useEffect(() => {
    let left = false
    const stopListening = api.onEvent((projectId, event) => {
      if (projectId !== project.id) return
      if (event.type === 'output') return setRunning((now) => now && { ...now, output: (now.output + event.text).slice(-KEPT_OUTPUT) })
      setRunning(null)
      if (event.type === 'ended') setRecord(event.record)
      else setError(event.problem)
      void refresh()
    })
    void refresh().then((state) => {
      if (left || state == null) return
      if (state.running != null) {
        setCommand(state.running.command)
        setRunning(state.running)
      } else if (state.notRun != null) setError(state.notRun)
      else if (opened == null && state.runs.length > 0) {
        setCommand(state.runs[0].command)
        void show(state.runs[0].id)
      }
    })
    return () => {
      left = true
      stopListening()
    }
  }, [api, project.id, opened, refresh, show])

  const output = React.useMemo(() => plainOutput(running?.output ?? record?.output ?? ''), [running?.output, record?.output])
  // Follows the output, unless the person scrolled up to read
  const atEnd = React.useRef(true)
  React.useLayoutEffect(() => {
    if (log.current != null && atEnd.current) log.current.scrollTop = log.current.scrollHeight
  }, [output])

  async function start(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setError(null)
    setRecord(null)
    atEnd.current = true
    setRunning({ command, output: '' })
    try {
      await api.start(project.id, { command, reset, items: opened != null ? [opened.item] : [] })
    } catch (err) {
      setRunning(null)
      setError(errorReason(err, 'The command could not be started.'))
    }
  }

  async function setUp(): Promise<void> {
    setSettingUp(true)
    setError(null)
    try {
      await api.setUp(project.id)
      await refresh()
    } catch (err) {
      setError(errorReason(err, 'This computer could not be set up.'))
    } finally {
      setSettingUp(false)
    }
  }

  async function saveLimits(limits: RunSpaceLimits): Promise<void> {
    await api.saveLimits(project.id, limits)
    await refresh()
  }

  async function allow({ list, entry }: Allowance): Promise<void> {
    // As they are now: the file can have changed since the screen was opened
    const { limits } = await api.get(project.id)
    await saveLimits({ ...limits, [list]: [...limits[list], entry] })
  }

  const busy = running != null
  const problem = space?.problem ?? null
  return (
    <ToolFrame
      name="Isolated run space"
      lesson={{ toolId: TOOL_ID, state: { limits: space?.limits ?? null, record, snapshots: space?.snapshots.length ?? 0 } satisfies RunSpaceLessonState }}
      workingOn={opened != null ? { id: opened.name, type: opened.item.type, name: opened.name } : undefined}
      sideLabel="Runs and snapshots"
      detailsLabel="Limits"
      result={
        busy ? (
          <ResultBar state="running" reason={running.command} />
        ) : error != null ? (
          <ResultBar state="failed" reason={error} />
        ) : problem != null ? (
          <ResultBar state="needs-you" reason={problem}>
            {space?.canSetUp === true && <Button size="sm" loading={settingUp} disabled={settingUp} onClick={() => void setUp()}>Set up this computer</Button>}
          </ResultBar>
        ) : record != null ? (
          <ResultBar state={stateOf(record)} reason={howItEnded(record, record.limits)}>
            {record.items.filter(({ type }) => type === 'evidence' || record.blocked.length > 0).map((item) => (
              <span key={item.type} className="flex items-center gap-1 text-xs text-text-muted">
                {itemTypeInfo(item.type).label}
                <SendItem projectId={project.id} currentToolId={TOOL_ID} source={{ name: (item.value as { name: string }).name, type: item.type, item, from: { tool: 'Isolated run space', madeBy: 'you', at: record.startedAt } }} />
              </span>
            ))}
          </ResultBar>
        ) : undefined
      }
      side={
        <>
          <h2 className="px-5 pb-1 pt-4 text-lg font-bold">Runs</h2>
          {space?.runs.length === 0 && <p className="px-5 pb-4 text-sm text-text-muted">None yet</p>}
          <ul aria-label="Runs" className="divide-y divide-border">
            {space?.runs.map((run) => (
              <li key={run.id}>
                <button
                  type="button"
                  disabled={busy}
                  aria-current={run.id === record?.id ? 'true' : undefined}
                  className={cn('w-full px-5 py-2.5 text-left -outline-offset-2 hover:bg-accent-subtle disabled:opacity-50', run.id === record?.id && 'bg-accent-subtle')}
                  onClick={() => {
                    setCommand(run.command)
                    void show(run.id)
                  }}
                >
                  <span className="block truncate font-mono text-xs" title={run.command}>{run.command}</span>
                  <span className="mt-1 flex items-center justify-between gap-2 text-xs text-text-muted">
                    <StateLabel state={stateOf(run)}>{shortEnd(run)}</StateLabel>
                    {relativeTime(Date.parse(run.startedAt))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {space != null && <Snapshots project={project} snapshots={space.snapshots} disabled={busy} onChanged={async () => void (await refresh())} />}
        </>
      }
      details={space != null && <LimitsForm limits={space.limits} save={saveLimits} onUnsaved={setUnsaved} />}
    >
      <div className="flex h-full flex-col">
        <form className="shrink-0 border-b border-border px-5 py-4" onSubmit={(event) => void start(event)}>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Input label="Command" className="font-mono" placeholder="npm test" value={command} disabled={busy} onChange={(event) => setCommand(event.target.value)} />
            </div>
            {busy ? (
              <Button
                key="stop"
                type="button"
                variant="secondary"
                loading={running.stopping}
                disabled={running.stopping}
                leftIcon={<Square size={14} aria-hidden="true" />}
                onClick={() => {
                  setRunning({ ...running, stopping: true })
                  void api.stop(project.id)
                }}
              >
                Stop
              </Button>
            ) : (
              <Button key="run" type="submit" disabled={command.trim() === '' || unsaved || space == null || problem != null} leftIcon={<Play size={14} aria-hidden="true" />}>Run</Button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="accent-accent" checked={reset} disabled={busy} onChange={(event) => setReset(event.target.checked)} />
              Undo its changes to files unless it passes
            </label>
            {unsaved && !busy && <span className="text-text-muted">Save the limits first</span>}
          </div>
        </form>
        <pre
          ref={log}
          role="log"
          aria-label="Output"
          tabIndex={0}
          className="min-h-40 flex-1 overflow-auto whitespace-pre-wrap break-words bg-floor px-5 py-4 font-mono text-xs"
          onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => (atEnd.current = scrollHeight - scrollTop - clientHeight < 20)}
        >
          {output}
        </pre>
        {!busy && record != null && space != null && (
          <div className="max-h-[50%] shrink-0 overflow-y-auto"><Attempts record={record} limits={space.limits} disabled={unsaved} allow={allow} /></div>
        )}
      </div>
    </ToolFrame>
  )
}
