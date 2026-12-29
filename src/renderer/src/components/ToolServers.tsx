import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import type { McpServerDefinition } from '@shared/pipeline-types'
import { commandFromText, commandToText, toolServerNameProblem, type ToolServerTool } from '@shared/tool-servers'

type Servers = Record<string, McpServerDefinition>

interface ToolServerDialogProps {
  projectPath: string
  /** The server to change, or none for a new one. */
  name?: string
  servers: Servers
  onClose: () => void
  onSaved: (name: string, servers: Servers) => void
}

export function ToolServerDialog({ projectPath, name: existing, servers, onClose, onSaved }: ToolServerDialogProps): React.JSX.Element {
  const [name, setName] = React.useState(existing ?? '')
  const [command, setCommand] = React.useState(existing != null ? commandToText(servers[existing]) : '')
  const [tools, setTools] = React.useState<ToolServerTool[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<'test' | 'save' | null>(null)
  const nameProblem = existing == null ? toolServerNameProblem(name, Object.keys(servers)) : null
  const incomplete = name === '' || command.trim() === '' || nameProblem != null

  async function run(what: 'test' | 'save', action: () => Promise<void>): Promise<void> {
    setBusy(what)
    setError(null)
    setTools(null)
    try {
      await action()
    } catch (err) {
      setError(errorReason(err, what === 'test' ? 'The server could not be tested' : 'The server could not be saved'))
    } finally {
      setBusy(null)
    }
  }
  const test = (): Promise<void> =>
    run('test', async () => setTools(await window.shopfloor.toolServers.test(projectPath, name, commandFromText(command))))
  const save = (): Promise<void> =>
    run('save', async () => onSaved(name, await window.shopfloor.toolServers.save(projectPath, name, commandFromText(command))))

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={existing != null ? `Tool server ${existing}` : 'New tool server'}
        footer={
          <>
            <Button variant="outline" size="sm" loading={busy === 'test'} disabled={incomplete || busy != null} onClick={() => void test()}>
              Test
            </Button>
            <Button size="sm" loading={busy === 'save'} disabled={incomplete || busy != null} onClick={() => void save()}>
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {existing == null && (
            <Input label="Name" placeholder="playwright" value={name} error={name === '' ? undefined : (nameProblem ?? undefined)} onChange={(event) => setName(event.target.value)} />
          )}
          <Input label="Command" placeholder="npx -y @playwright/mcp@latest" value={command} onChange={(event) => setCommand(event.target.value)} />
          {error != null && <p role="alert" className="whitespace-pre-wrap break-words text-sm text-error">{error}</p>}
          {tools != null && (
            <div role="status" className="text-sm">
              <p className="font-medium text-text">{tools.length === 0 ? 'It works, but has no tools' : `It works, with ${tools.length} ${tools.length === 1 ? 'tool' : 'tools'}`}</p>
              <ul aria-label="Tools" className="mt-2 max-h-48 divide-y divide-border overflow-y-auto">
                {tools.map((tool) => (
                  <li key={tool.name} className="py-1.5">
                    <span className="font-mono text-xs text-text">{tool.name}</span>
                    {tool.description != null && <span className="block truncate text-xs text-text-muted">{tool.description}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The tool servers of a project, on its settings page. */
export function ToolServersSection({ projectPath }: { projectPath: string }): React.JSX.Element {
  const [servers, setServers] = React.useState<Servers | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  /** The name of the one that is open, or '' for a new one. */
  const [editing, setEditing] = React.useState<string | null>(null)

  React.useEffect(() => {
    window.shopfloor.toolServers.list(projectPath).then(setServers, (err: unknown) => setError(errorReason(err, 'The tool servers could not be read')))
  }, [projectPath])

  async function remove(name: string, definition: McpServerDefinition): Promise<void> {
    setError(null)
    try {
      setServers(await window.shopfloor.toolServers.remove(projectPath, name))
      const undo = (): void => {
        window.shopfloor.toolServers.save(projectPath, name, definition).then(setServers, (err: unknown) => setError(errorReason(err, 'The server could not be saved')))
      }
      toast.success(`Removed ${name}`, { action: { label: 'Undo', onClick: undo } })
    } catch (err) {
      setError(errorReason(err, 'The server could not be removed'))
    }
  }

  return (
    <section aria-label="Tool servers" className="mt-8 max-w-lg">
      <h2 className="mb-4 text-sm font-semibold text-text">Tool servers</h2>
      {error != null && <p role="alert" className="mb-2 text-sm text-error">{error}</p>}
      {servers != null && Object.keys(servers).length > 0 && (
        <ul className="mb-3 divide-y divide-border border-y border-border">
          {Object.entries(servers).map(([name, definition]) => (
            <li key={name} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-text">{name}</p>
                <p className="truncate font-mono text-xs text-text-muted">{commandToText(definition)}</p>
              </div>
              <Button variant="ghost" size="sm" aria-label={`Edit ${name}`} onClick={() => setEditing(name)}>Edit</Button>
              <Button variant="ghost" size="sm" aria-label={`Remove ${name}`} onClick={() => void remove(name, definition)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" variant="outline" disabled={servers == null} onClick={() => setEditing('')}>Add tool server</Button>
      {editing != null && servers != null && (
        <ToolServerDialog
          projectPath={projectPath}
          name={editing === '' ? undefined : editing}
          servers={servers}
          onClose={() => setEditing(null)}
          onSaved={(_name, saved) => {
            setServers(saved)
            setEditing(null)
          }}
        />
      )}
    </section>
  )
}
