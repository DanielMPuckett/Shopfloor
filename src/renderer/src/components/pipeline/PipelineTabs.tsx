import React, { useState, useRef, useEffect } from 'react'
import { Plus, X } from 'lucide-react'

interface PipelineTabsProps {
  pipelineNames: string[]
  activePipeline: string
  onSelect: (name: string) => void
  onAdd: (name: string) => void
  onRename: (oldName: string, newName: string) => void
  onDelete: (name: string) => void
}

export function PipelineTabs({
  pipelineNames,
  activePipeline,
  onSelect,
  onAdd,
  onRename,
  onDelete
}: PipelineTabsProps): React.JSX.Element {
  const [editingTab, setEditingTab] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const tabs = useRef(new Map<string, HTMLButtonElement>())

  useEffect(() => {
    if (editingTab != null) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editingTab])

  function startEdit(name: string): void {
    setEditingTab(name)
    setEditValue(name)
  }

  const focusAfter = useRef<string | null>(null)
  useEffect(() => {
    if (focusAfter.current == null) return
    const tab = tabs.current.get(focusAfter.current)
    if (tab == null) return
    tab.focus()
    focusAfter.current = null
  })

  function commitEdit(): void {
    if (editingTab == null) return
    const trimmed = editValue.trim()
    if (trimmed && trimmed !== editingTab && !pipelineNames.includes(trimmed)) {
      onRename(editingTab, trimmed)
      if (focusAfter.current != null) focusAfter.current = trimmed
    }
    setEditingTab(null)
  }

  function handleAddPipeline(): void {
    let base = 'pipeline'
    let counter = 2
    while (pipelineNames.includes(base)) {
      base = `pipeline-${counter++}`
    }
    onAdd(base)
  }

  function handleKeyDown(e: React.KeyboardEvent, name: string): void {
    if (e.key === 'F2') {
      e.preventDefault()
      startEdit(name)
      return
    }
    if (e.key === 'Delete' && pipelineNames.length > 1) {
      e.preventDefault()
      const at = pipelineNames.indexOf(name)
      focusAfter.current = pipelineNames[at + 1] ?? pipelineNames[at - 1] ?? null
      onDelete(name)
      return
    }
    const move = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (move === 0) return
    e.preventDefault()
    const next = pipelineNames[(pipelineNames.indexOf(name) + move + pipelineNames.length) % pipelineNames.length]
    if (next === undefined) return
    onSelect(next)
    tabs.current.get(next)?.focus()
  }

  return (
    <div className="flex items-center border-b border-border px-4 gap-1 overflow-x-auto">
      <div role="tablist" aria-label="Pipelines" className="flex items-center gap-1">
        {pipelineNames.map((name) => {
          const isActive = name === activePipeline
          return (
            <div
              key={name}
              role="presentation"
              className={`group flex items-center gap-1 border-b-2 whitespace-nowrap ${
                isActive ? 'border-accent text-text' : 'border-transparent text-text-muted hover:text-text'
              }`}
            >
              {editingTab === name ? (
                <input
                  ref={inputRef}
                  aria-label={`New name for ${name}`}
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onBlur={commitEdit}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== 'Escape') return
                    focusAfter.current = name
                    if (e.key === 'Enter') commitEdit()
                    else setEditingTab(null)
                  }}
                  className="mx-3 my-1.5 w-24 rounded border border-accent bg-bg-subtle px-1 text-sm"
                />
              ) : (
                <button
                  type="button"
                  role="tab"
                  ref={(el) => {
                    if (el != null) tabs.current.set(name, el)
                    else tabs.current.delete(name)
                  }}
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  title="F2 renames, Delete removes"
                  className="px-3 py-2 text-sm select-none"
                  onClick={() => onSelect(name)}
                  onDoubleClick={() => startEdit(name)}
                  onKeyDown={(e) => handleKeyDown(e, name)}
                >
                  {name}
                </button>
              )}
              {pipelineNames.length > 1 && (
                <button
                  type="button"
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-0.5 rounded hover:bg-bg-subtle text-text-muted hover:text-error"
                  onClick={() => onDelete(name)}
                  aria-label={`Delete pipeline ${name}`}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          )
        })}
      </div>
      <button
        type="button"
        onClick={handleAddPipeline}
        className="p-2 text-text-muted hover:text-text transition-colors"
        aria-label="Add pipeline"
      >
        <Plus size={14} />
      </button>
    </div>
  )
}
