// M4-05: ties `FileTree` and `FileEditorPane` together into the file-tree +
// editor slice of the Code screen's layout (`docs/DESIGN.md`'s `Code | File
// tree, editor and terminal, servers, preview and CI` row). Full Code-screen
// routing/composition alongside the terminal (`TerminalPane.tsx`, M4-04) and
// the servers/preview/CI slices is M4-09, per that component's own header
// comment — this component only owns the tree+editor half, sized to fill
// whatever space its caller gives it (`flex: 1, minHeight: 0`) so an M4-09
// caller can stack it above a reserved terminal strip without this
// component assuming it owns the full screen height.
import * as React from 'react'
import { FileTree } from './FileTree'
import { FileEditorPane } from './FileEditorPane'

export interface CodeEditorProps {
  /** Worktree path for a run-scoped session, or the project's main checkout
   *  path — the caller decides which, same convention as `TerminalPane`. */
  rootPath: string
  theme: 'light' | 'dark'
}

export function CodeEditor({ rootPath, theme }: CodeEditorProps): React.JSX.Element {
  const [selectedPath, setSelectedPath] = React.useState<string | null>(null)
  const [openPath, setOpenPath] = React.useState<string | null>(null)
  const [dirtyPath, setDirtyPath] = React.useState<string | null>(null)

  const dirtyPaths = React.useMemo(() => (dirtyPath != null ? new Set([dirtyPath]) : new Set<string>()), [dirtyPath])

  function handleDirtyChange(path: string | null, dirty: boolean): void {
    setDirtyPath(dirty ? path : null)
  }

  function handlePathRemoved(removedPath: string): void {
    if (openPath === removedPath || openPath?.startsWith(`${removedPath}/`)) {
      setOpenPath(null)
    }
    if (selectedPath === removedPath || selectedPath?.startsWith(`${removedPath}/`)) {
      setSelectedPath(null)
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
      <FileTree
        rootPath={rootPath}
        selectedPath={selectedPath}
        dirtyPaths={dirtyPaths}
        onSelect={setSelectedPath}
        onOpen={(path) => { setSelectedPath(path); setOpenPath(path) }}
        onPathRemoved={handlePathRemoved}
      />
      <FileEditorPane
        rootPath={rootPath}
        theme={theme}
        openPath={openPath}
        onDirtyChange={handleDirtyChange}
        onClose={() => setOpenPath(null)}
      />
    </div>
  )
}
