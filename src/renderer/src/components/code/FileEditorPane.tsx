// M4-05: production implementation of the editor pane explored in
// `src/stories/FileEditor.stories.tsx` — Monaco reused exactly as
// `YamlEditor.tsx` configures it (`BASE_EDITOR_OPTIONS`, extracted into
// `monacoOptions.ts` so both share one source of truth), generalized by file
// extension (`fileLanguage.ts`) instead of hardcoded `'yaml'`.
//
// Conflict handling reuses `PipelineBuilder.tsx`'s disk-conflict banner
// pattern (see that file's "Conflict banner" block), generalized for an
// arbitrary open file instead of just `shopfloor.yaml`: this file is watched
// (`window.shopfloor.files.watch`) while open, and an external disk change
// either silently refreshes the buffer (no unsaved edits) or surfaces the
// same "Use disk / Keep mine" banner (unsaved edits exist) — the AstService/
// pipelineStore precedent this mirrors never needed a third option either.
import * as React from 'react'
import { AlertTriangle, Columns2, X } from 'lucide-react'
import { T } from '@components/pipeline/graph/tokens'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'
import { MonacoDiffEditor, MonacoEditor } from './MonacoEditor'
import { BASE_EDITOR_OPTIONS, defineShopfloorTheme, monacoTheme } from './monacoOptions'
import { languageForPath, fileNameFromPath } from './fileLanguage'

type Mode = 'edit' | 'diff'

interface LoadedFile {
  path: string
  buffer: string
  savedContent: string
  binary: boolean
}

export interface FileEditorPaneProps {
  rootPath: string
  theme: 'light' | 'dark'
  openPath: string | null
  /** Reports dirty state for the currently open path up to the parent, which
   *  feeds it to `FileTree`'s `dirtyPaths` for the tree-row dot. */
  onDirtyChange: (path: string | null, dirty: boolean) => void
  onClose: () => void
}

export function FileEditorPane({ rootPath, theme, openPath, onDirtyChange, onClose }: FileEditorPaneProps): React.JSX.Element {
  const [loaded, setLoaded] = React.useState<LoadedFile | null>(null)
  const [mode, setMode] = React.useState<Mode>('edit')
  const [diffOriginal, setDiffOriginal] = React.useState<string | null>(null)
  const [conflict, setConflict] = React.useState<{ diskContent: string } | null>(null)
  const [saving, setSaving] = React.useState(false)
  const watchedPathRef = React.useRef<string | null>(null)

  const dirty = loaded != null && !loaded.binary && loaded.buffer !== loaded.savedContent

  // Load the file's content whenever the open path changes, and (un)watch it
  // on disk so an external change (an agent run touching it, a teammate's
  // edit) can be noticed while this tab is open.
  React.useEffect(() => {
    let cancelled = false
    setConflict(null)
    setMode('edit')
    setDiffOriginal(null)

    if (watchedPathRef.current != null) {
      void window.shopfloor.files.unwatch(rootPath, watchedPathRef.current)
      watchedPathRef.current = null
    }

    if (openPath == null) {
      setLoaded(null)
      return
    }

    setLoaded(null)
    window.shopfloor.files
      .read(rootPath, openPath)
      .then((result) => {
        if (cancelled) return
        setLoaded({
          path: openPath,
          buffer: result.content ?? '',
          savedContent: result.content ?? '',
          binary: result.binary
        })
        void window.shopfloor.files.watch(rootPath, openPath)
        watchedPathRef.current = openPath
      })
      .catch((err) => {
        if (cancelled) return
        toast.error(err instanceof Error ? err.message : 'Failed to open the file')
      })

    return () => {
      cancelled = true
    }
  }, [rootPath, openPath])

  // Stop watching on unmount too (not just on path change).
  React.useEffect(() => {
    return () => {
      if (watchedPathRef.current != null) {
        void window.shopfloor.files.unwatch(rootPath, watchedPathRef.current)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // External disk-change listener — one subscription for the pane's whole
  // lifetime, filtered to the currently-open+watched path so a change
  // notification for a file this tab isn't showing (a stale async response
  // from a just-closed tab) can't be misapplied.
  React.useEffect(() => {
    const unsub = window.shopfloor.files.onChanged((event) => {
      if (event.rootPath !== rootPath || event.path !== watchedPathRef.current) return
      setLoaded((prev) => {
        if (prev?.path !== event.path) return prev
        if (prev.buffer !== prev.savedContent) {
          // Unsaved local edits exist — surface the conflict banner instead
          // of silently clobbering them (PipelineBuilder.tsx's precedent).
          setConflict({ diskContent: event.content })
          return prev
        }
        return { ...prev, buffer: event.content, savedContent: event.content }
      })
    })
    return unsub
  }, [rootPath])

  React.useEffect(() => {
    onDirtyChange(openPath, dirty)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openPath, dirty])

  async function handleSave(contentToSave?: string): Promise<void> {
    if (loaded == null) return
    const content = contentToSave ?? loaded.buffer
    setSaving(true)
    try {
      await window.shopfloor.files.write(rootPath, loaded.path, content)
      setLoaded((prev) => (prev == null ? prev : { ...prev, buffer: content, savedContent: content }))
      setConflict(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  function handleUseDisk(): void {
    if (conflict == null || loaded == null) return
    setLoaded({ ...loaded, buffer: conflict.diskContent, savedContent: conflict.diskContent })
    setConflict(null)
    toast.success('Kept disk version')
  }

  function handleKeepMine(): void {
    if (loaded == null) return
    void handleSave(loaded.buffer)
    toast.success('Kept your changes')
  }

  async function ensureDiffOriginal(path: string): Promise<void> {
    const result = await window.shopfloor.files.readAtHead(rootPath, path)
    setDiffOriginal(result.content ?? '')
  }

  function handleSetMode(next: Mode): void {
    setMode(next)
    if (next === 'diff' && openPath != null && diffOriginal == null) {
      void ensureDiffOriginal(openPath)
    }
  }

  if (openPath == null) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.muted, fontSize: 'var(--text-sm)' }}>
        Select a file to open it
      </div>
    )
  }

  if (loaded == null) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.muted, fontSize: 'var(--text-sm)' }}>
        Loading…
      </div>
    )
  }

  const lang = languageForPath(loaded.path)
  const editorTheme = monacoTheme(theme)

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      {conflict != null && (
        <div className="flex items-center gap-3 px-4 py-2 bg-[var(--color-warning)]/15 border-b border-[var(--color-warning)]/30 text-sm">
          <AlertTriangle size={16} className="text-[var(--color-warning)] shrink-0" />
          <span className="flex-1 text-[var(--color-text)]">
            <strong>Conflict:</strong> {fileNameFromPath(loaded.path)} was edited on disk while you had unsaved changes.
          </span>
          <Button size="sm" variant="outline" onClick={handleUseDisk}>
            Use disk
          </Button>
          <Button size="sm" variant="outline" onClick={handleKeepMine}>
            Keep mine
          </Button>
        </div>
      )}

      {/* Tab bar */}
      <div style={{ display: 'flex', alignItems: 'center', borderBottom: `1px solid ${T.line}`, height: 36 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '0 10px',
            height: '100%',
            borderRight: `1px solid ${T.line}`,
            fontSize: 'var(--text-sm)'
          }}
        >
          {dirty && (
            <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: T.needsYou, display: 'inline-block' }} />
          )}
          <span>{fileNameFromPath(loaded.path)}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tab"
            style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer', display: 'flex' }}
          >
            <X size={12} />
          </button>
        </div>

        <div style={{ flex: 1 }} />

        <div style={{ display: 'flex', border: `1px solid ${T.line}`, marginRight: 10 }}>
          <button
            type="button"
            onClick={() => handleSetMode('edit')}
            style={{
              padding: '4px 10px',
              fontSize: 'var(--text-xs)',
              background: mode === 'edit' ? T.ground : 'transparent',
              color: mode === 'edit' ? T.ink : T.muted,
              border: 'none',
              cursor: 'pointer'
            }}
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => handleSetMode('diff')}
            disabled={loaded.binary}
            style={{
              padding: '4px 10px',
              fontSize: 'var(--text-xs)',
              background: mode === 'diff' ? T.ground : 'transparent',
              color: mode === 'diff' ? T.ink : T.muted,
              border: 'none',
              cursor: loaded.binary ? 'default' : 'pointer',
              opacity: loaded.binary ? 0.5 : 1,
              display: 'flex',
              alignItems: 'center',
              gap: 4
            }}
          >
            <Columns2 size={12} /> Diff
          </button>
        </div>

        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => void handleSave()}
          style={{
            margin: '0 10px',
            padding: '4px 12px',
            fontSize: 'var(--text-xs)',
            background: dirty ? T.running : 'transparent',
            color: dirty ? T.floor : T.muted,
            border: `1px solid ${dirty ? T.running : T.line}`,
            cursor: dirty && !saving ? 'pointer' : 'default'
          }}
        >
          Save
        </button>
      </div>

      {/* Body */}
      <div style={{ flex: 1, minHeight: 0 }}>
        {loaded.binary ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: T.muted, fontSize: 'var(--text-sm)' }}>
            Can&apos;t display this file (binary or too large).
          </div>
        ) : mode === 'edit' ? (
          <MonacoEditor
            height="100%"
            defaultLanguage={lang}
            path={loaded.path}
            value={loaded.buffer}
            theme={editorTheme}
            beforeMount={defineShopfloorTheme}
            options={{ ...BASE_EDITOR_OPTIONS, readOnly: false }}
            onChange={(v) => {
              if (v == null) return
              setLoaded((prev) => (prev == null ? prev : { ...prev, buffer: v }))
            }}
            onMount={(editor, monaco) => {
              editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
                void handleSave(editor.getValue())
              })
            }}
          />
        ) : (
          <MonacoDiffEditor
            height="100%"
            language={lang}
            original={diffOriginal ?? ''}
            modified={loaded.buffer}
            theme={editorTheme}
            beforeMount={defineShopfloorTheme}
            options={{ ...BASE_EDITOR_OPTIONS, readOnly: true, renderSideBySide: true }}
          />
        )}
      </div>
    </div>
  )
}
