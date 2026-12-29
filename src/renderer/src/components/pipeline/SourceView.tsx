import * as React from 'react'
import { Button } from '../ui/Button'
import { gatesLine } from '../../lib/yaml-notes'
import { YamlEditor } from './YamlEditor'

interface SourceViewProps {
  projectPath: string
  theme: 'light' | 'dark'
  /** Changes when the pipelines change, so that text nobody has edited stays current. */
  revision: unknown
  /** While two versions of the file wait for a choice, there is no single text to edit. */
  locked: boolean
}

/** `shopfloor.yaml` as text. Nothing is saved until it is valid and the person saves it. */
export function SourceView({ projectPath, theme, revision, locked }: SourceViewProps): React.JSX.Element {
  const [saved, setSaved] = React.useState<string | null>(null)
  const [text, setText] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const edited = saved != null && text !== saved
  const editedRef = React.useRef(edited)
  editedRef.current = edited
  const gatesAt = gatesLine(text)

  const reload = React.useCallback(async (): Promise<void> => {
    const source = await window.shopfloor.pipeline.getSource(projectPath)
    setSaved(source)
    setText(source)
    setError(null)
  }, [projectPath])

  React.useEffect(() => {
    if (!editedRef.current) void reload()
  }, [reload, revision])

  async function save(after: string): Promise<void> {
    if (saved == null || after === saved) return
    const result = await window.shopfloor.pipeline.saveSource(projectPath, saved, after)
    if (result.ok) {
      setSaved(after)
      setError(null)
    } else {
      setError(result.line != null ? `Line ${result.line}: ${result.message}` : result.message)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-border px-4 py-1.5 text-xs">
        <span className="text-text-muted">shopfloor.yaml{edited ? ', not saved' : ''}</span>
        {error != null && <span role="alert" className="text-error">{error}</span>}
        {error == null && gatesAt != null && (
          <span className="text-text-muted">Line {gatesAt}: gates has no effect. Rules on steps do this job.</span>
        )}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" disabled={!edited} onClick={() => void reload()}>Undo my changes</Button>
        <Button size="sm" disabled={!edited || locked} onClick={() => void save(text)}>Save</Button>
      </div>
      {saved != null && (
        <YamlEditor value={text} theme={theme} readOnly={locked} onChange={setText} onSave={(value) => void save(value)} />
      )}
    </div>
  )
}
