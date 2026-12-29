import * as React from 'react'
import type { DiffEditorProps, EditorProps } from '@monaco-editor/react'

// The editor is large, so it is read from disk the first time one opens.
async function load(): Promise<typeof import('@monaco-editor/react')> {
  await import('./monacoSetup')
  return import('@monaco-editor/react')
}

const LazyEditor = React.lazy(() => load().then((m) => ({ default: m.Editor })))
const LazyDiffEditor = React.lazy(() => load().then((m) => ({ default: m.DiffEditor })))

const loading = <div className="flex h-full items-center justify-center text-sm text-text-muted">Loading…</div>

/** The text editor that is part of the app. Use this, not `@monaco-editor/react`, which downloads one. */
export function MonacoEditor(props: EditorProps): React.JSX.Element {
  return <React.Suspense fallback={loading}><LazyEditor {...props} /></React.Suspense>
}

export function MonacoDiffEditor(props: DiffEditorProps): React.JSX.Element {
  return <React.Suspense fallback={loading}><LazyDiffEditor {...props} /></React.Suspense>
}
