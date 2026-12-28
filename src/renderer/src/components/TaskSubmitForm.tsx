import * as React from 'react'
import { Paperclip, X } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { PipelineSelect } from '@components/PipelineSelect'
import { usePipelineChoice } from '@renderer/lib/use-pipeline-choice'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_IMAGES = 5

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AttachedImage {
  name: string
  dataUrl: string
  /** URL used for thumbnail src (objectURL in production, dataUrl in tests) */
  previewUrl: string
}

interface TaskSubmitFormProps {
  projectId: string
  projectPath?: string
  onTaskCreated?: (taskId: string) => void
  /** Pre-populated images for Storybook / testing only */
  initialImages?: Array<{ name: string; dataUrl: string }>
  /** Set (to a new object reference) to pre-fill the form from a GitHub issue */
  prefill?: { title: string; description: string; sourceIssueNumber: number; sourceIssueUrl: string } | null
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function readAsDataURL(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (): void => resolve(reader.result as string)
    reader.onerror = (): void => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TaskSubmitForm({
  projectId,
  projectPath,
  onTaskCreated,
  initialImages,
  prefill
}: TaskSubmitFormProps): React.JSX.Element {
  const pipeline = usePipelineChoice(projectId, projectPath)
  const [title, setTitle] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [sourceIssue, setSourceIssue] = React.useState<{ number: number; url: string } | null>(null)

  React.useEffect(() => {
    if (prefill == null) return
    setTitle(prefill.title)
    setDescription(prefill.description)
    setSourceIssue({ number: prefill.sourceIssueNumber, url: prefill.sourceIssueUrl })
  }, [prefill])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [images, setImages] = React.useState<AttachedImage[]>(() =>
    (initialImages ?? []).map((img) => ({ ...img, previewUrl: img.dataUrl }))
  )
  const [imageError, setImageError] = React.useState<string | null>(null)
  const [isDragOver, setIsDragOver] = React.useState(false)
  const [activeQuests, setActiveQuests] = React.useState<Array<{ id: string; title: string }>>([])
  const [selectedQuestId, setSelectedQuestId] = React.useState<string>('')

  React.useEffect(() => {
    if (projectPath == null) return
    window.shopfloor.quests.list(projectPath, projectId).then((quests) => {
      setActiveQuests(quests.filter((q) => q.status === 'active').map((q) => ({ id: q.id, title: q.title })))
    }).catch(() => {})
  }, [projectPath, projectId])

  const fileInputRef = React.useRef<HTMLInputElement>(null)

  // Revoke object URLs when images are removed to avoid memory leaks
  function revokePreviewUrls(imgs: AttachedImage[]): void {
    imgs.forEach((img) => {
      if (img.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(img.previewUrl)
      }
    })
  }

  async function processFiles(files: FileList | File[]): Promise<void> {
    const fileArray = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (fileArray.length === 0) return

    const remaining = MAX_IMAGES - images.length
    if (remaining <= 0) {
      setImageError(`Maximum ${MAX_IMAGES} images allowed`)
      return
    }

    if (fileArray.length > remaining) {
      setImageError(
        `Only ${remaining} more image${remaining === 1 ? '' : 's'} can be added (max ${MAX_IMAGES})`
      )
    } else {
      setImageError(null)
    }

    const toProcess = fileArray.slice(0, remaining)
    const newImages = await Promise.all(
      toProcess.map(async (file) => {
        const previewUrl = URL.createObjectURL(file)
        const dataUrl = await readAsDataURL(file)
        return { name: file.name, dataUrl, previewUrl }
      })
    )

    setImages((prev) => [...prev, ...newImages])
  }

  function removeImage(index: number): void {
    setImages((prev) => {
      const removed = prev[index]
      if (removed.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(removed.previewUrl)
      }
      return prev.filter((_, i) => i !== index)
    })
    setImageError(null)
  }

  async function handleSubmit(): Promise<void> {
    if (!title.trim() || !description.trim()) return

    setLoading(true)
    setError(null)

    try {
      const task = await window.shopfloor.tasks.create(projectId, {
        title: title.trim(),
        description: description.trim(),
        images: images.map(({ name, dataUrl }) => ({ name, dataUrl })),
        sourceIssueNumber: sourceIssue?.number,
        sourceIssueUrl: sourceIssue?.url
      })
      const { runId } = await window.shopfloor.runs.submit(task.id, pipeline.name)
      pipeline.remember()
      if (selectedQuestId !== '' && projectPath != null) {
        await window.shopfloor.quests.linkRun(projectPath, selectedQuestId, runId)
      }
      setTitle('')
      setDescription('')
      setSelectedQuestId('')
      setSourceIssue(null)
      revokePreviewUrls(images)
      setImages([])
      setImageError(null)
      onTaskCreated?.(task.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit task')
    } finally {
      setLoading(false)
    }
  }

  const isValid = title.trim().length > 0 && description.trim().length > 0

  return (
    <form
      onSubmit={(e): void => {
        e.preventDefault()
        void handleSubmit()
      }}
      onDragOver={(e): void => {
        e.preventDefault()
        setIsDragOver(true)
      }}
      onDragLeave={(): void => setIsDragOver(false)}
      onDrop={(e): void => {
        e.preventDefault()
        setIsDragOver(false)
        void processFiles(e.dataTransfer.files)
      }}
      style={{
        borderTop: '1px solid var(--color-border)',
        padding: '1rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
        backgroundColor: isDragOver
          ? 'color-mix(in srgb, var(--color-accent) 6%, var(--color-bg))'
          : 'var(--color-bg)',
        outline: isDragOver ? '2px dashed var(--color-running)' : 'none',
        outlineOffset: '-2px',
        transition: 'background-color 0.15s ease'
      }}
    >
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e): void => {
          if (e.target.files) {
            void processFiles(e.target.files)
            // Reset so the same file can be re-added after removal
            e.target.value = ''
          }
        }}
      />

      <h3
        style={{
          fontSize: 'var(--text-xs)',
          fontWeight: 600,
          color: 'var(--color-text-muted)'
        }}
      >
        New Task
      </h3>

      {sourceIssue != null && (
        <div
          data-testid="source-issue-chip"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-muted)',
            backgroundColor: 'var(--color-bg-subtle)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            padding: '0.375rem 0.625rem'
          }}
        >
          <span>Linked to issue #{sourceIssue.number}</span>
          <button
            type="button"
            onClick={(): void => setSourceIssue(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-muted)',
              cursor: 'pointer',
              fontSize: 'var(--text-xs)',
              padding: 0
            }}
          >
            Unlink
          </button>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <label
          htmlFor="task-title"
          style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-muted)' }}
        >
          Title
        </label>
        <input
          id="task-title"
          data-testid="task-title-input"
          type="text"
          value={title}
          onChange={(e): void => setTitle(e.target.value)}
          placeholder="e.g. Add dark mode toggle"
          disabled={loading}
          required
          style={{
            padding: '0.5rem 0.75rem',
            fontSize: 'var(--text-sm)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-subtle)',
            color: 'var(--color-text)',
            outline: 'none',
            width: '100%'
          }}
          onFocus={(e): void => {
            e.currentTarget.style.borderColor = 'var(--color-running)'
          }}
          onBlur={(e): void => {
            e.currentTarget.style.borderColor = 'var(--color-border)'
          }}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <label
          htmlFor="task-description"
          style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-muted)' }}
        >
          Description
        </label>
        <textarea
          id="task-description"
          data-testid="task-description-input"
          value={description}
          onChange={(e): void => setDescription(e.target.value)}
          onKeyDown={(e): void => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              void handleSubmit()
            }
          }}
          placeholder="Describe what needs to be done… (Ctrl+Enter to submit)"
          disabled={loading}
          required
          rows={3}
          style={{
            padding: '0.5rem 0.75rem',
            fontSize: 'var(--text-sm)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-subtle)',
            color: 'var(--color-text)',
            outline: 'none',
            width: '100%',
            resize: 'vertical',
            fontFamily: 'var(--font-sans)',
            minHeight: '4.5rem'
          }}
          onFocus={(e): void => {
            e.currentTarget.style.borderColor = 'var(--color-running)'
          }}
          onBlur={(e): void => {
            e.currentTarget.style.borderColor = 'var(--color-border)'
          }}
        />
      </div>

      <PipelineSelect choice={pipeline} disabled={loading} />

      {/* Link to quest — only shown when there are active quests */}
      {activeQuests.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          <label
            htmlFor="task-quest-link"
            style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-muted)' }}
          >
            Link to Quest (optional)
          </label>
          <select
            id="task-quest-link"
            value={selectedQuestId}
            onChange={(e): void => setSelectedQuestId(e.target.value)}
            disabled={loading}
            style={{
              padding: '0.5rem 0.75rem',
              fontSize: 'var(--text-sm)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-subtle)',
              color: 'var(--color-text)',
              outline: 'none',
              width: '100%'
            }}
          >
            <option value="">— none —</option>
            {activeQuests.map((q) => (
              <option key={q.id} value={q.id}>{q.title}</option>
            ))}
          </select>
        </div>
      )}

      {/* Image thumbnails */}
      {images.length > 0 && (
        <div
          style={{
            display: 'flex',
            gap: '0.5rem',
            flexWrap: 'wrap'
          }}
        >
          {images.map((img, i) => (
            <div
              key={`${img.name}-${i}`}
              style={{ position: 'relative', flexShrink: 0 }}
              title={img.name}
            >
              <img
                src={img.previewUrl}
                alt={img.name}
                style={{
                  width: '3.5rem',
                  height: '3.5rem',
                  objectFit: 'cover',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                  display: 'block'
                }}
              />
              <button
                type="button"
                aria-label={`Remove image ${img.name}`}
                onClick={(): void => removeImage(i)}
                style={{
                  position: 'absolute',
                  top: '-0.375rem',
                  right: '-0.375rem',
                  width: '1rem',
                  height: '1rem',
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: 'var(--color-error)',
                  color: 'var(--color-on-accent)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 0,
                  lineHeight: 1
                }}
              >
                <X size={8} strokeWidth={3} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Image error */}
      {imageError !== null && (
        <p
          role="alert"
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--color-warning)',
            backgroundColor: 'color-mix(in srgb, var(--color-warning) 10%, transparent)',
            padding: '0.375rem 0.625rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid color-mix(in srgb, var(--color-warning) 25%, transparent)'
          }}
        >
          {imageError}
        </p>
      )}

      {/* Submit error */}
      {error !== null && (
        <p
          role="alert"
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--color-error)',
            backgroundColor: 'color-mix(in srgb, var(--color-error) 10%, transparent)',
            padding: '0.5rem 0.75rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid color-mix(in srgb, var(--color-error) 25%, transparent)'
          }}
        >
          {error}
        </p>
      )}

      {/* Action row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
        {/* Attach button */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={loading || images.length >= MAX_IMAGES}
          onClick={(): void => fileInputRef.current?.click()}
          title={
            images.length >= MAX_IMAGES
              ? `Maximum ${MAX_IMAGES} images reached`
              : 'Attach images'
          }
          aria-label="Attach images"
          style={{ color: 'var(--color-text-muted)', flexShrink: 0 }}
        >
          <Paperclip size={16} />
        </Button>

        <span style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)', flex: 1 }}>
          {images.length > 0
            ? `${images.length}/${MAX_IMAGES} image${images.length === 1 ? '' : 's'}`
            : 'Drag images or click the paperclip'}
        </span>

        {/* Submit button */}
        <button
          type="submit"
          disabled={loading || !isValid}
          style={{
            padding: '0.5rem 1rem',
            fontSize: 'var(--text-sm)',
            fontWeight: 500,
            borderRadius: 'var(--radius-md)',
            border: 'none',
            cursor: loading || !isValid ? 'not-allowed' : 'pointer',
            backgroundColor: loading || !isValid ? 'var(--color-bg-subtle)' : 'var(--color-accent)',
            color: loading || !isValid ? 'var(--color-text-muted)' : 'var(--color-on-accent)',
            transition: 'background-color 0.15s ease',
            flexShrink: 0
          }}
          onMouseEnter={(e): void => {
            if (!loading && isValid) {
              e.currentTarget.style.backgroundColor = 'var(--color-accent-hover)'
            }
          }}
          onMouseLeave={(e): void => {
            if (!loading && isValid) {
              e.currentTarget.style.backgroundColor = 'var(--color-accent)'
            }
          }}
        >
          {loading ? 'Submitting…' : 'Submit Task'}
        </button>
      </div>
    </form>
  )
}
