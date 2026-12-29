// M4-05: production implementation of the file tree explored in
// `src/stories/FileEditor.stories.tsx` (`Designs/M4-05 File Editor`) — see
// that file's header comment and `.context/implementations/ux-designer-m4-phase-a4.md`
// for the full design rationale (why inline rename/delete/create instead of
// a modal, why the dirty dot is amber and appears on both tab and tree row).
//
// Real IPC (`window.shopfloor.files.*`) replaces the story's hardcoded
// `TREE` constant. Every mutation (create/rename/delete) reloads the whole
// tree from disk afterward rather than patching local state in place — the
// tree is small enough per worktree that this is simpler and can't drift
// from what's actually on disk, which matters more here than the extra
// round trip.
import * as React from 'react'
import {
  Folder,
  FolderOpen,
  FileText,
  FileCode,
  ChevronRight,
  ChevronDown,
  Plus
} from 'lucide-react'
import { T } from '@components/pipeline/graph/tokens'
import type { FileTreeNode } from '@shared/ipc-types'
import { toast } from '@components/ui/Toast'

function isCodeFile(name: string): boolean {
  return /\.(ts|tsx|js|jsx|json|yaml|yml|py|go|rs|css|html)$/i.test(name)
}

function FileIcon({ name }: { name: string }): React.JSX.Element {
  const Icon = isCodeFile(name) ? FileCode : FileText
  return <Icon size={14} color={T.muted} />
}

function parentOf(path: string): string {
  const idx = path.lastIndexOf('/')
  return idx === -1 ? '' : path.slice(0, idx)
}

function joinPath(dir: string, name: string): string {
  return dir === '' ? name : `${dir}/${name}`
}

interface InlineInputProps {
  initialValue: string
  onCommit: (value: string) => void
  onCancel: () => void
}

function InlineInput({ initialValue, onCommit, onCancel }: InlineInputProps): React.JSX.Element {
  const [value, setValue] = React.useState(initialValue)
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          const trimmed = value.trim()
          if (trimmed === '') { onCancel(); return }
          onCommit(trimmed)
        } else if (e.key === 'Escape') {
          onCancel()
        }
      }}
      onBlur={() => {
        const trimmed = value.trim()
        if (trimmed === '' || trimmed === initialValue) onCancel()
        else onCommit(trimmed)
      }}
      style={{
        background: T.ground,
        border: `1px solid ${T.running}`,
        color: T.ink,
        fontFamily: T.font,
        fontSize: 'var(--text-sm)',
        padding: '1px 4px',
        width: 160
      }}
    />
  )
}

function ContextMenu({
  x,
  y,
  onRename,
  onDelete,
  onClose
}: {
  x: number
  y: number
  onRename: () => void
  onDelete: () => void
  onClose: () => void
}): React.JSX.Element {
  const [confirmingDelete, setConfirmingDelete] = React.useState(false)
  return (
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={onClose} />
      <div
        style={{
          position: 'fixed',
          left: x,
          top: y,
          zIndex: 41,
          background: T.side,
          border: `1px solid ${T.line}`,
          minWidth: 150,
          fontSize: 'var(--text-sm)'
        }}
      >
        <button type="button" onClick={() => { onRename(); onClose() }} style={menuItemStyle}>
          Rename
        </button>
        <button
          type="button"
          onClick={() => {
            if (confirmingDelete) {
              onDelete()
              onClose()
            } else {
              setConfirmingDelete(true)
            }
          }}
          style={{ ...menuItemStyle, color: confirmingDelete ? T.failed : T.ink }}
        >
          {confirmingDelete ? 'Confirm delete' : 'Delete'}
        </button>
      </div>
    </>
  )
}

const menuItemStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  textAlign: 'left',
  padding: '6px 12px',
  background: 'transparent',
  border: 'none',
  color: T.ink,
  fontFamily: T.font,
  fontSize: 'var(--text-sm)',
  cursor: 'pointer'
}

interface TreeState {
  expanded: Set<string>
  renaming: string | null
  creatingIn: string | null
}

function TreeRow({
  node,
  depth,
  state,
  setState,
  selectedPath,
  dirtyPaths,
  onSelect,
  onOpen,
  onRename,
  onDelete,
  onCreateCommit
}: {
  node: FileTreeNode
  depth: number
  state: TreeState
  setState: (s: TreeState) => void
  selectedPath: string | null
  dirtyPaths: Set<string>
  onSelect: (path: string) => void
  onOpen: (path: string) => void
  onRename: (oldPath: string, newName: string) => void
  onDelete: (path: string) => void
  onCreateCommit: (dirPath: string, name: string) => void
}): React.JSX.Element {
  const [menu, setMenu] = React.useState<{ x: number; y: number } | null>(null)
  const isFolder = node.kind === 'folder'
  const isExpanded = state.expanded.has(node.path)
  const isRenaming = state.renaming === node.path
  const isSelected = selectedPath === node.path
  const isDirty = !isFolder && dirtyPaths.has(node.path)

  function toggle(): void {
    if (!isFolder) return
    const next = new Set(state.expanded)
    if (isExpanded) next.delete(node.path)
    else next.add(node.path)
    setState({ ...state, expanded: next })
  }

  return (
    <div>
      <div
        role="treeitem"
        tabIndex={0}
        aria-expanded={isFolder ? isExpanded : undefined}
        aria-selected={isSelected}
        onClick={() => {
          onSelect(node.path)
          if (isFolder) toggle()
          else onOpen(node.path)
        }}
        onKeyDown={(e) => {
          // Keys typed into the rename box are its own.
          if (e.target !== e.currentTarget) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.currentTarget.click()
          } else if (isFolder && (e.key === 'ArrowRight') !== isExpanded && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
            e.preventDefault()
            toggle()
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const rows = Array.from(e.currentTarget.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])
            rows[rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu({ x: e.clientX, y: e.clientY })
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          paddingLeft: 8 + depth * 16,
          paddingRight: 8,
          height: 26,
          cursor: 'pointer',
          background: isSelected ? T.ground : 'transparent',
          fontSize: 'var(--text-sm)'
        }}
      >
        {isFolder ? (
          <>
            {isExpanded ? <ChevronDown size={12} color={T.muted} /> : <ChevronRight size={12} color={T.muted} />}
            {isExpanded ? <FolderOpen size={14} color={T.muted} /> : <Folder size={14} color={T.muted} />}
          </>
        ) : (
          <>
            <span style={{ width: 12 }} />
            <FileIcon name={node.name} />
          </>
        )}
        {isRenaming ? (
          <InlineInput
            initialValue={node.name}
            onCommit={(value) => { onRename(node.path, value); setState({ ...state, renaming: null }) }}
            onCancel={() => setState({ ...state, renaming: null })}
          />
        ) : (
          <span style={{ flex: 1, color: T.ink }}>{node.name}</span>
        )}
        {isDirty && !isRenaming && (
          <span
            aria-hidden
            title="Unsaved changes"
            style={{ width: 6, height: 6, borderRadius: '50%', background: T.needsYou, display: 'inline-block', flexShrink: 0 }}
          />
        )}
      </div>
      {isFolder && isExpanded && (
        <div>
          {(node.children ?? []).map((child) => (
            <TreeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              state={state}
              setState={setState}
              selectedPath={selectedPath}
              dirtyPaths={dirtyPaths}
              onSelect={onSelect}
              onOpen={onOpen}
              onRename={onRename}
              onDelete={onDelete}
              onCreateCommit={onCreateCommit}
            />
          ))}
          {state.creatingIn === node.path && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, paddingLeft: 8 + (depth + 1) * 16, height: 26 }}>
              <span style={{ width: 12 }} />
              <FileText size={14} color={T.muted} />
              <InlineInput
                initialValue=""
                onCommit={(value) => { onCreateCommit(node.path, value); setState({ ...state, creatingIn: null }) }}
                onCancel={() => setState({ ...state, creatingIn: null })}
              />
            </div>
          )}
        </div>
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onRename={() => setState({ ...state, renaming: node.path })}
          onDelete={() => onDelete(node.path)}
        />
      )}
    </div>
  )
}

export interface FileTreeProps {
  rootPath: string
  selectedPath: string | null
  /** Paths (relative, forward-slash) that have unsaved local edits — drives
   *  the amber dirty dot, reusing `LibraryItemEditor.tsx`'s convention. */
  dirtyPaths: Set<string>
  onOpen: (path: string) => void
  onSelect: (path: string) => void
  /** Called after a rename/delete affecting the currently-open file, so the
   *  editor pane can close/retarget its tab. */
  onPathRemoved: (path: string) => void
  /** Bumped by the parent to force a reload (e.g. after an external disk
   *  change notification unrelated to a tree mutation made here). */
  reloadToken?: number
}

export function FileTree({
  rootPath,
  selectedPath,
  dirtyPaths,
  onOpen,
  onSelect,
  onPathRemoved,
  reloadToken
}: FileTreeProps): React.JSX.Element {
  const [tree, setTree] = React.useState<FileTreeNode[] | null>(null)
  const [state, setState] = React.useState<TreeState>({ expanded: new Set(), renaming: null, creatingIn: null })

  const loadTree = React.useCallback(() => {
    window.shopfloor.files.list(rootPath).then(setTree).catch(() => setTree([]))
  }, [rootPath])

  React.useEffect(() => { loadTree() }, [loadTree, reloadToken])

  async function handleRename(oldPath: string, newName: string): Promise<void> {
    const newPath = joinPath(parentOf(oldPath), newName)
    try {
      await window.shopfloor.files.rename(rootPath, oldPath, newPath)
      if (selectedPath === oldPath || selectedPath?.startsWith(`${oldPath}/`)) {
        onPathRemoved(oldPath)
      }
      loadTree()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to rename')
    }
  }

  async function handleDelete(path: string): Promise<void> {
    try {
      await window.shopfloor.files.delete(rootPath, path)
      if (selectedPath === path || selectedPath?.startsWith(`${path}/`)) {
        onPathRemoved(path)
      }
      loadTree()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete')
    }
  }

  async function handleCreateCommit(dirPath: string, name: string): Promise<void> {
    const path = joinPath(dirPath, name)
    try {
      await window.shopfloor.files.create(rootPath, path, 'file')
      loadTree()
      onOpen(path)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create file')
    }
  }

  function startCreate(): void {
    // Seed under the selected folder, or its parent if a file is selected,
    // or the root if nothing is selected — matches the story's behavior.
    let dir = ''
    if (selectedPath != null) {
      const selectedNode = findNode(tree ?? [], selectedPath)
      dir = selectedNode?.kind === 'folder' ? selectedPath : parentOf(selectedPath)
    }
    if (dir !== '') {
      setState((s) => ({ ...s, expanded: new Set(s.expanded).add(dir), creatingIn: dir }))
    } else {
      setState((s) => ({ ...s, creatingIn: '' }))
    }
  }

  return (
    <div style={{ width: 240, borderRight: `1px solid ${T.line}`, display: 'flex', flexDirection: 'column', background: T.side }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderBottom: `1px solid ${T.line}` }}>
        <span style={{ fontSize: 'var(--text-xs)', color: T.muted }}>Files</span>
        <button
          type="button"
          aria-label="New file"
          onClick={startCreate}
          style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer', display: 'flex' }}
        >
          <Plus size={14} />
        </button>
      </div>
      <div role="tree" aria-label="Files" style={{ flex: 1, overflowY: 'auto', paddingTop: 4 }}>
        {tree == null ? (
          <div style={{ padding: 10, color: T.muted, fontSize: 'var(--text-xs)' }}>Loading…</div>
        ) : (
          <>
            {tree.map((node) => (
              <TreeRow
                key={node.path}
                node={node}
                depth={0}
                state={state}
                setState={setState}
                selectedPath={selectedPath}
                dirtyPaths={dirtyPaths}
                onSelect={onSelect}
                onOpen={onOpen}
                onRename={(oldPath, newName) => void handleRename(oldPath, newName)}
                onDelete={(path) => void handleDelete(path)}
                onCreateCommit={(dirPath, name) => void handleCreateCommit(dirPath, name)}
              />
            ))}
            {state.creatingIn === '' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, paddingLeft: 8, height: 26 }}>
                <span style={{ width: 12 }} />
                <FileText size={14} color={T.muted} />
                <InlineInput
                  initialValue=""
                  onCommit={(value) => { void handleCreateCommit('', value); setState((s) => ({ ...s, creatingIn: null })) }}
                  onCancel={() => setState((s) => ({ ...s, creatingIn: null }))}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function findNode(nodes: FileTreeNode[], path: string): FileTreeNode | null {
  for (const node of nodes) {
    if (node.path === path) return node
    if (node.kind === 'folder') {
      const found = findNode(node.children ?? [], path)
      if (found != null) return found
    }
  }
  return null
}
