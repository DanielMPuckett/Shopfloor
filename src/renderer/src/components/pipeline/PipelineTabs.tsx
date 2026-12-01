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

  function commitEdit(): void {
    if (editingTab == null) return
    const trimmed = editValue.trim()
    if (trimmed && trimmed !== editingTab && !pipelineNames.includes(trimmed)) {
      onRename(editingTab, trimmed)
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

  return (
    <div className="flex items-center border-b border-[var(--color-border)] px-4 gap-1 overflow-x-auto">
      {pipelineNames.map((name) => {
        const isActive = name === activePipeline
        const isEditing = editingTab === name
        return (
          <div
            key={name}
            className={`group flex items-center gap-1.5 px-3 py-2 cursor-pointer select-none border-b-2 transition-colors whitespace-nowrap ${
              isActive
                ? 'border-[var(--color-accent)] text-[var(--color-text)]'
                : 'border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
            onClick={() => { if (!isEditing) onSelect(name) }}
            onDoubleClick={() => startEdit(name)}
          >
            {isEditing ? (
              <input
                ref={inputRef}
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onBlur={commitEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitEdit()
                  if (e.key === 'Escape') setEditingTab(null)
                }}
                className="text-sm bg-[var(--color-bg-subtle)] border border-[var(--color-accent)] rounded px-1 outline-none w-24"
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <span className="text-sm">{name}</span>
            )}
            {pipelineNames.length > 1 && (
              <button
                className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-error)] transition-all"
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete(name)
                }}
                aria-label={`Delete pipeline ${name}`}
              >
                <X size={12} />
              </button>
            )}
          </div>
        )
      })}
      <button
        onClick={handleAddPipeline}
        className="p-2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
        aria-label="Add pipeline"
      >
        <Plus size={14} />
      </button>
    </div>
  )
}
