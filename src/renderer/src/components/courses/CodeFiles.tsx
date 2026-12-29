import * as React from 'react'
import { MonacoEditor } from '@components/code/MonacoEditor'
import { FileCode, Plus, X } from 'lucide-react'
import type { CodeTaskFile } from '@shared/ipc-types'
import { languageForPath } from '@components/code/fileLanguage'
import { BASE_EDITOR_OPTIONS, defineShopfloorTheme, monacoTheme } from '@components/code/monacoOptions'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { useAppStore } from '@stores/appStore'
import { cn } from '@renderer/lib/utils'

export interface CodeFilesProps {
  /** Tells these files apart from others with the same names. */
  id: string
  label: string
  files: CodeTaskFile[]
  onChange: (files: CodeTaskFile[]) => void
}

/** A path inside the folder, or null when it isn't one. */
export function cleanPath(typed: string): string | null {
  const parts = typed.trim().replace(/\\/g, '/').split('/')
  return parts.every((p) => p !== '' && p !== '.' && p !== '..') && !/^[a-z]:/i.test(parts[0]) ? parts.join('/') : null
}

/** A small set of files to edit: their names on the left, the open one on the right. */
export function CodeFiles({ id, label, files, onChange }: CodeFilesProps): React.JSX.Element {
  const theme = useAppStore((s) => s.theme)
  const [openPath, setOpenPath] = React.useState<string | null>(null)
  const [newName, setNewName] = React.useState<string | null>(null)
  const open = files.find((f) => f.path === openPath) ?? files.at(0)

  const path = newName == null ? null : cleanPath(newName)
  const taken = files.some((f) => f.path === path)

  function add(): void {
    if (path == null || taken) return
    onChange([...files, { path, content: '' }])
    setOpenPath(path)
    setNewName(null)
  }

  return (
    <section aria-label={label} className="flex h-72 min-w-0 border-y border-border">
      <div className="flex w-48 shrink-0 flex-col overflow-y-auto border-r border-border py-1">
        {files.map((file) => (
          <div key={file.path} className={cn('flex items-center', file === open && 'bg-bg-raised')}>
            <button
              type="button"
              aria-current={file === open ? 'true' : undefined}
              onClick={() => setOpenPath(file.path)}
              className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left text-sm text-text"
            >
              <FileCode size={14} className="shrink-0 text-text-muted" />
              <span className="truncate">{file.path}</span>
            </button>
            <button
              type="button"
              aria-label={`Remove ${file.path}`}
              onClick={() => onChange(files.filter((f) => f !== file))}
              className="p-1.5 text-text-muted hover:text-text"
            >
              <X size={12} />
            </button>
          </div>
        ))}
        {newName == null ? (
          <Button variant="ghost" size="sm" className="justify-start px-2" leftIcon={<Plus size={14} />} onClick={() => setNewName('')}>
            Add file
          </Button>
        ) : (
          <form
            className="p-2"
            onSubmit={(e) => {
              e.preventDefault()
              add()
            }}
          >
            <Input
              autoFocus
              aria-label="File name"
              value={newName}
              error={taken ? 'There is a file with this name.' : newName.trim() !== '' && path == null ? 'Not a file name.' : undefined}
              onChange={(e) => setNewName(e.target.value)}
              onBlur={() => (path == null || taken ? setNewName(null) : add())}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setNewName(null)
              }}
            />
          </form>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {open != null && (
          <MonacoEditor
            height="100%"
            path={`course/${id}/${open.path}`}
            language={languageForPath(open.path)}
            value={open.content}
            theme={monacoTheme(theme)}
            beforeMount={defineShopfloorTheme}
            options={{ ...BASE_EDITOR_OPTIONS, ariaLabel: open.path }}
            onChange={(content) => {
              if (content != null && content !== open.content) {
                onChange(files.map((f) => (f.path === open.path ? { ...f, content } : f)))
              }
            }}
          />
        )}
      </div>
    </section>
  )
}
