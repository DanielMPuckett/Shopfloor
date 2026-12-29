/**
 * THROWAWAY DESIGN — not for production (ticket M4-05, design pass)
 *
 * What this shows: the "Code" screen's file tree + editor, per
 * `docs/DESIGN.md`'s screen table — `Code | File tree, editor and terminal,
 * servers, preview and CI`. This ticket only covers the file tree + editor
 * slice; the terminal (M4-04) and the servers/preview/CI slices are other
 * tickets being built in parallel and are stubbed here as an empty strip at
 * the bottom so the editor's layout doesn't silently assume the full width/
 * height of the screen.
 *
 * Key decisions:
 *
 * 1. Classic two(+)-pane split IS right here, per DESIGN.md's own Code row —
 *    this isn't an app inventing an IDE layout from scratch, it's matching a
 *    layout the design doc already committed to. File tree | editor, divided
 *    by a line (DESIGN.md: "No cards or boxed containers. Lines divide
 *    regions"), not a card/panel border. No sidebar chrome, no icons-as-
 *    navigation — the tree is the navigation for this screen.
 *
 * 2. Diff is a view MODE, not a popup. Per DESIGN.md's no-modal rule and the
 *    precedent set by the Review screen ("Files, diff / guided tour /
 *    preview, checks and verdict" — diff is one of several in-place views,
 *    not an overlay), the editor header gets an Edit/Diff segmented toggle.
 *    Switching to Diff swaps the editor pane's content for a Monaco
 *    `DiffEditor` (original = worktree's git HEAD content, modified =
 *    current on-disk/open-buffer content) in the exact same pane — same
 *    tab bar, same position, nothing floats over anything else. This also
 *    means diff is per-open-file, consistent with everything else in this
 *    pane being per-file (tabs, dirty dot, save).
 *
 * 3. Monaco reused exactly as `YamlEditor.tsx` already configures it — same
 *    theme mapping (`vs-dark`/`vs` from the app theme), same options
 *    (minimap off, fontSize 13, wordWrap on, tabSize 2, automaticLayout).
 *    The only addition is `defaultLanguage` now varies by file extension
 *    instead of being hardcoded to `'yaml'`, since this editor opens
 *    arbitrary files, not just `shopfloor.yaml`. The YAML-schema wiring
 *    (`configureMonaco` / `shopfloor-yaml.schema.json`) stays specific to
 *    `shopfloor.yaml`/`*.shopfloor.yaml` and still applies when one of those
 *    is the open file — this editor doesn't need its own schema story,
 *    it's the same Monaco instance YamlEditor already sets up.
 *
 * 4. Unsaved-changes indicator reuses the existing "dirty dot" convention
 *    from `LibraryItemEditor.tsx` (local-copy dirty state) rather than
 *    inventing a new one: a small filled circle in the app's `needsYou`
 *    amber, which this app already uses outside run-state contexts for
 *    "there's an action for you here" (pending-override highlight, local-
 *    copy dirty cue). Here it appears (a) on the file's tab, before the
 *    filename, and (b) on the file's row in the tree, after the filename —
 *    so a file with unsaved changes is identifiable whether you're scanning
 *    the tree or the open tabs. Save (Ctrl/Cmd+S or an explicit Save button)
 *    clears it, exactly like `YamlEditor.tsx`'s existing save command.
 *
 * 5. File ops are a right-click context menu + inline rename, not a modal
 *    form. Right-click any tree row → Rename / Delete. Rename swaps the
 *    row's label for a text input in place (same row, same position — no
 *    dialog). Delete asks for confirmation inline (a two-step "Delete? /
 *    Confirm" button swap in the menu itself, not a separate modal) since
 *    deleting a file is destructive and un-diffable once gone. "New file"
 *    is a toolbar "+" affordance above the tree that opens the same kind of
 *    inline input as rename, seeded as a child of the selected folder (or
 *    the tree root if nothing/a file is selected).
 *
 * 6. Diff colors match the library editor's existing diff convention
 *    (`T.done` green for additions, `T.failed` red for removals,
 *    strikethrough on removals) — described there as "the same done/failed
 *    colors a code-diff reader already expects (git-style green/red)," a
 *    pre-existing convention distinct from the run-state palette. Monaco's
 *    built-in DiffEditor renders its own diff gutter/coloring; this mockup
 *    doesn't need to reproduce that by hand, only match the app's dark
 *    theme to it (`vs-dark`), which Monaco's diff view supports natively.
 *
 * Open questions for the implementing engineer:
 *   - Git-diff source: the acceptance criteria says the diff must reflect
 *     "the worktree's git state after an agent run has touched files" — this
 *     mockup hardcodes the "original" (pre-change) text for the DiffEditor's
 *     left side. The real implementation needs an IPC call that returns a
 *     file's content at HEAD (or whatever ref the worktree is scoped to) —
 *     not designed here, flagged for the API Manager/backend engineer.
 *   - Multi-file diff summary: this mockup's diff mode is per-open-tab only.
 *     If the real feature needs "list every changed file in this worktree"
 *     (e.g. after an agent run, before opening any of them), that's a
 *     separate list view not explored here — possibly a tree-row badge
 *     (modified/added/deleted marker) rather than a whole new screen, but
 *     that's a product call, not designed in this pass.
 *   - Large/binary files: not explored. Monaco can choke on very large files
 *     and can't render binary/image files at all — the real editor will need
 *     a fallback (read-only notice, or an image preview for image files)
 *     that this mockup doesn't cover.
 *   - Delete confirmation is an inline two-step button swap here for speed;
 *     if deletions can cascade (deleting a non-empty folder), that may
 *     warrant a stronger confirmation than this mockup's single click-again.
 *   - Concurrent edit conflict (file changed on disk by an agent run while a
 *     tab has unsaved local edits) isn't designed here — `PipelineBuilder.tsx`
 *     already has a "Conflict: ... edited on disk while you had unsaved
 *     changes" banner for exactly this shape of problem on `shopfloor.yaml`;
 *     the implementing engineer should probably reuse that banner pattern
 *     for arbitrary files rather than invent a second conflict UI.
 *
 * Variants to consider: a three-pane layout (tree | editor | terminal) was
 * considered for completeness with DESIGN.md's full Code-screen row, but
 * the terminal itself is M4-04's design, built in parallel — this mockup
 * reserves a bottom strip (visually present, functionally empty) so the
 * engineer wiring both together can see that the editor pane's height
 * assumption already accounts for a terminal docked below it, without this
 * file needing to guess M4-04's actual design.
 */
import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { MonacoDiffEditor, MonacoEditor } from '@components/code/MonacoEditor'
import {
  Folder,
  FolderOpen,
  FileText,
  FileCode,
  ChevronRight,
  ChevronDown,
  Plus,
  X,
  Columns2
} from 'lucide-react'

// ---------------------------------------------------------------------------
// docs/DESIGN.md tokens, hardcoded — same rationale as every other recent
// exploration file (LibraryItemEditor.stories.tsx, graph/tokens.ts's `T`):
// the app's live CSS vars still carry the purple-accent look DESIGN.md
// rejects and haven't been migrated yet.
// ---------------------------------------------------------------------------

const T = {
  ground: '#2b3235',
  floor: '#1e2427',
  side: '#252b2e',
  line: '#414b4f',
  ink: '#e9ece7',
  muted: '#9eabaf',
  waiting: '#6f7c81',
  running: '#5aa9e6',
  done: '#4fb3a9',
  needsYou: '#f2b705',
  failed: '#e4572e',
  font: '"Barlow Semi Condensed", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace'
}

function Frame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div style={{ background: T.floor, padding: 0, height: '100vh', fontFamily: T.font, color: T.ink }}>
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tree model — a small hardcoded worktree, deep enough to show nesting,
// a dirty file, and a newly-created (untracked) file.
// ---------------------------------------------------------------------------

type TreeNode =
  | { kind: 'folder'; name: string; path: string; children: TreeNode[] }
  | { kind: 'file'; name: string; path: string; status: 'clean' | 'dirty' | 'untracked' }

const TREE: TreeNode = {
  kind: 'folder',
  name: 'shopfloor-worktree',
  path: '/',
  children: [
    {
      kind: 'folder',
      name: 'src',
      path: '/src',
      children: [
        {
          kind: 'folder',
          name: 'main',
          path: '/src/main',
          children: [
            { kind: 'file', name: 'runner.ts', path: '/src/main/runner.ts', status: 'dirty' },
            { kind: 'file', name: 'registry.ts', path: '/src/main/registry.ts', status: 'clean' }
          ]
        },
        {
          kind: 'folder',
          name: 'renderer',
          path: '/src/renderer',
          children: [
            { kind: 'file', name: 'App.tsx', path: '/src/renderer/App.tsx', status: 'clean' }
          ]
        }
      ]
    },
    { kind: 'file', name: 'shopfloor.yaml', path: '/shopfloor.yaml', status: 'clean' },
    { kind: 'file', name: 'notes.md', path: '/notes.md', status: 'untracked' },
    { kind: 'file', name: 'README.md', path: '/README.md', status: 'clean' }
  ]
}

function extLanguage(name: string): string {
  if (name.endsWith('.ts') || name.endsWith('.tsx')) return 'typescript'
  if (name.endsWith('.yaml') || name.endsWith('.yml')) return 'yaml'
  if (name.endsWith('.md')) return 'markdown'
  if (name.endsWith('.json')) return 'json'
  return 'plaintext'
}

function FileIcon({ name }: { name: string }): React.JSX.Element {
  const isCode = name.endsWith('.ts') || name.endsWith('.tsx') || name.endsWith('.yaml') || name.endsWith('.json')
  const Icon = isCode ? FileCode : FileText
  return <Icon size={14} color={T.muted} />
}

// ---------------------------------------------------------------------------
// Context menu — in-place, dismissible on outside click. Not a modal: it
// doesn't block the rest of the screen and disappears on any other
// interaction.
// ---------------------------------------------------------------------------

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
  const [confirmingDelete, setConfirmingDelete] = useState(false)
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
          fontSize: 13
        }}
      >
        <button
          type="button"
          onClick={() => { onRename(); onClose() }}
          style={menuItemStyle}
        >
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
  fontSize: 13,
  cursor: 'pointer'
}

// ---------------------------------------------------------------------------
// Tree row + recursive tree
// ---------------------------------------------------------------------------

interface TreeState {
  expanded: Set<string>
  selected: string | null
  openTab: string | null
  renaming: string | null
  creatingIn: string | null
}

function TreeRow({
  node,
  depth,
  state,
  setState,
  onOpen
}: {
  node: TreeNode
  depth: number
  state: TreeState
  setState: (s: TreeState) => void
  onOpen: (path: string) => void
}): React.JSX.Element {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const isExpanded = state.expanded.has(node.path)
  const isRenaming = state.renaming === node.path
  const isSelected = state.selected === node.path

  function toggle(): void {
    if (node.kind !== 'folder') return
    const next = new Set(state.expanded)
    if (isExpanded) next.delete(node.path)
    else next.add(node.path)
    setState({ ...state, expanded: next })
  }

  return (
    <div>
      <div
        onClick={() => {
          setState({ ...state, selected: node.path })
          if (node.kind === 'folder') toggle()
          else onOpen(node.path)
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
          fontSize: 13
        }}
      >
        {node.kind === 'folder' ? (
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
          <input
            autoFocus
            defaultValue={node.name}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') setState({ ...state, renaming: null })
            }}
            onBlur={() => setState({ ...state, renaming: null })}
            style={{
              background: T.ground,
              border: `1px solid ${T.running}`,
              color: T.ink,
              fontFamily: T.font,
              fontSize: 13,
              padding: '1px 4px',
              width: 140
            }}
          />
        ) : (
          <span style={{ flex: 1, color: T.ink }}>{node.name}</span>
        )}
        {node.kind === 'file' && node.status !== 'clean' && !isRenaming && (
          <span
            aria-hidden
            title={node.status === 'dirty' ? 'Unsaved changes' : 'Untracked (new file)'}
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: T.needsYou,
              display: 'inline-block',
              flexShrink: 0
            }}
          />
        )}
      </div>
      {node.kind === 'folder' && isExpanded && (
        <div>
          {node.children.map((child) => (
            <TreeRow key={child.path} node={child} depth={depth + 1} state={state} setState={setState} onOpen={onOpen} />
          ))}
          {state.creatingIn === node.path && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, paddingLeft: 8 + (depth + 1) * 16, height: 26 }}>
              <span style={{ width: 12 }} />
              <FileText size={14} color={T.muted} />
              <input
                autoFocus
                placeholder="new-file.ts"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') setState({ ...state, creatingIn: null })
                }}
                onBlur={() => setState({ ...state, creatingIn: null })}
                style={{
                  background: T.ground,
                  border: `1px solid ${T.running}`,
                  color: T.ink,
                  fontFamily: T.font,
                  fontSize: 13,
                  padding: '1px 4px',
                  width: 140
                }}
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
          onDelete={() => { /* throwaway: no-op */ }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Editor pane — tabs + Edit/Diff toggle + Monaco Editor/DiffEditor, mirroring
// YamlEditor.tsx's theme/option setup.
// ---------------------------------------------------------------------------

const FILE_CONTENT: Record<string, { original: string; modified: string }> = {
  '/src/main/runner.ts': {
    original:
      "export function runPipeline(steps: Step[]): Promise<Result> {\n  const provider = getProvider('ollama')\n  return provider.run(steps)\n}\n",
    modified:
      "export function runPipeline(steps: Step[], providerId: string): Promise<Result> {\n  const provider = getProvider(providerId)\n  return provider.run(steps)\n}\n"
  },
  '/src/main/registry.ts': {
    original: "export const providers = ['ollama', 'openai']\n",
    modified: "export const providers = ['ollama', 'openai']\n"
  },
  '/shopfloor.yaml': {
    original: 'pipelines:\n  - name: default\n    steps: []\n',
    modified: 'pipelines:\n  - name: default\n    steps: []\n'
  },
  '/notes.md': {
    original: '',
    modified: '# Notes\n\nUntracked scratch file — never committed upstream.\n'
  },
  '/README.md': {
    original: '# Shopfloor\n',
    modified: '# Shopfloor\n'
  }
}

function fileName(path: string): string {
  return path.split('/').pop() ?? path
}

function EditorPane({
  openPath,
  dirty,
  mode,
  setMode,
  onClose
}: {
  openPath: string | null
  dirty: boolean
  mode: 'edit' | 'diff'
  setMode: (m: 'edit' | 'diff') => void
  onClose: () => void
}): React.JSX.Element {
  if (openPath == null) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.muted, fontSize: 13 }}>
        Select a file to open it
      </div>
    )
  }

  const content = FILE_CONTENT[openPath] ?? { original: '', modified: '' }
  const lang = extLanguage(openPath)

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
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
            fontSize: 13
          }}
        >
          {dirty && (
            <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: T.needsYou, display: 'inline-block' }} />
          )}
          <span>{fileName(openPath)}</span>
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

        {/* Edit/Diff mode toggle — a view switch, not a popup */}
        <div style={{ display: 'flex', border: `1px solid ${T.line}`, marginRight: 10 }}>
          <button
            type="button"
            onClick={() => setMode('edit')}
            style={{
              padding: '4px 10px',
              fontSize: 12,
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
            onClick={() => setMode('diff')}
            style={{
              padding: '4px 10px',
              fontSize: 12,
              background: mode === 'diff' ? T.ground : 'transparent',
              color: mode === 'diff' ? T.ink : T.muted,
              border: 'none',
              cursor: 'pointer',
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
          disabled={!dirty}
          style={{
            margin: '0 10px',
            padding: '4px 12px',
            fontSize: 12,
            background: dirty ? T.running : 'transparent',
            color: dirty ? T.floor : T.muted,
            border: `1px solid ${dirty ? T.running : T.line}`,
            cursor: dirty ? 'pointer' : 'default'
          }}
        >
          Save
        </button>
      </div>

      {/* Editor / diff body */}
      <div style={{ flex: 1, minHeight: 0 }}>
        {mode === 'edit' ? (
          <MonacoEditor
            height="100%"
            defaultLanguage={lang}
            path={openPath}
            value={content.modified}
            theme="vs-dark"
            options={{
              readOnly: false,
              minimap: { enabled: false },
              fontSize: 13,
              lineNumbers: 'on',
              scrollBeyondLastLine: false,
              wordWrap: 'on',
              tabSize: 2,
              insertSpaces: true,
              automaticLayout: true
            }}
          />
        ) : (
          <MonacoDiffEditor
            height="100%"
            language={lang}
            original={content.original}
            modified={content.modified}
            theme="vs-dark"
            options={{
              readOnly: true,
              minimap: { enabled: false },
              fontSize: 13,
              renderSideBySide: true,
              scrollBeyondLastLine: false,
              automaticLayout: true
            }}
          />
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Whole screen
// ---------------------------------------------------------------------------

function FileEditorScreen({ initialOpen, initialMode }: { initialOpen: string | null; initialMode: 'edit' | 'diff' }): React.JSX.Element {
  const [state, setState] = useState<TreeState>({
    expanded: new Set(['/', '/src', '/src/main', '/src/renderer']),
    selected: initialOpen,
    openTab: initialOpen,
    renaming: null,
    creatingIn: null
  })
  const [mode, setMode] = useState<'edit' | 'diff'>(initialMode)

  const dirtyPaths = new Set(['/src/main/runner.ts'])

  return (
    <Frame>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          {/* File tree */}
          <div style={{ width: 240, borderRight: `1px solid ${T.line}`, display: 'flex', flexDirection: 'column', background: T.side }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderBottom: `1px solid ${T.line}` }}>
              <span style={{ fontSize: 12, color: T.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>Files</span>
              <button
                type="button"
                aria-label="New file"
                onClick={() => setState({ ...state, creatingIn: state.selected ?? '/' })}
                style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer', display: 'flex' }}
              >
                <Plus size={14} />
              </button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', paddingTop: 4 }}>
              <TreeRow
                node={TREE}
                depth={0}
                state={state}
                setState={setState}
                onOpen={(path) => setState({ ...state, openTab: path, selected: path })}
              />
            </div>
          </div>

          {/* Editor */}
          <EditorPane
            openPath={state.openTab}
            dirty={state.openTab != null && dirtyPaths.has(state.openTab)}
            mode={mode}
            setMode={setMode}
            onClose={() => setState({ ...state, openTab: null })}
          />
        </div>

        {/* Reserved strip for M4-04's terminal (not designed here) */}
        <div style={{ height: 120, borderTop: `1px solid ${T.line}`, background: T.ground, display: 'flex', alignItems: 'center', padding: '0 12px', color: T.muted, fontSize: 12, fontFamily: T.mono }}>
          (terminal — M4-04, not part of this design pass)
        </div>
      </div>
    </Frame>
  )
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

const meta = {
  title: 'Designs/M4-05 File Editor',
  // An early exploration with its own colours. Hidden from the component list Claude reads.
  tags: ['!manifest'],
  component: FileEditorScreen
} satisfies Meta<typeof FileEditorScreen>

export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = {
  args: { initialOpen: null, initialMode: 'edit' }
}

export const EditingCleanFile: Story = {
  name: 'Editing a clean file',
  args: { initialOpen: '/src/main/registry.ts', initialMode: 'edit' }
}

export const EditingDirtyFile: Story = {
  name: 'Unsaved changes (dirty dot on tab + tree row)',
  args: { initialOpen: '/src/main/runner.ts', initialMode: 'edit' }
}

export const DiffView: Story = {
  name: 'Diff mode against worktree git state',
  args: { initialOpen: '/src/main/runner.ts', initialMode: 'diff' }
}

export const UntrackedFile: Story = {
  name: 'Newly created / untracked file',
  args: { initialOpen: '/notes.md', initialMode: 'edit' }
}
