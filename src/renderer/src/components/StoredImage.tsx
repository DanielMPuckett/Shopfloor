import * as React from 'react'
import { Dialog, DialogContent, DialogTrigger } from '@components/ui/Dialog'
import type { TaskImage } from '@shared/ipc-types'

/** An image that Shopfloor keeps in the project's folder. */
export function StoredImage({ name, filePath, className }: { name: string; filePath: string; className?: string }): React.JSX.Element {
  const [dataUrl, setDataUrl] = React.useState<string | null>(null)
  const [missing, setMissing] = React.useState(false)

  React.useEffect(() => {
    let current = true
    window.shopfloor.images.read(filePath).then(
      (url) => current && setDataUrl(url),
      () => current && setMissing(true)
    )
    return () => {
      current = false
    }
  }, [filePath])

  if (missing) return <span className="text-xs text-text-muted">{name} is no longer there</span>
  if (dataUrl == null) return <span className="text-xs text-text-muted">Loading {name}…</span>
  return <img src={dataUrl} alt={name} className={className} />
}

/** The images attached to a task. Each opens at its full size. */
export function TaskImages({ taskId }: { taskId: string }): React.JSX.Element | null {
  const [images, setImages] = React.useState<TaskImage[]>([])

  React.useEffect(() => {
    let current = true
    window.shopfloor.tasks.getImages(taskId).then(
      (found) => current && setImages(found),
      () => {} // The task itself is still usable without them
    )
    return () => {
      current = false
    }
  }, [taskId])

  if (images.length === 0) return null
  return (
    <ul aria-label="Attached images" className="flex flex-wrap gap-2 border-b border-border px-4 py-2">
      {images.map(({ id, filename, filePath }) => (
        <li key={id}>
          <Dialog>
            <DialogTrigger asChild>
              <button type="button" aria-label={`Open ${filename}`} title={filename} className="block">
                <StoredImage name={filename} filePath={filePath} className="h-12 w-12 rounded-md object-cover" />
              </button>
            </DialogTrigger>
            <DialogContent title={filename} size="lg">
              <StoredImage name={filename} filePath={filePath} className="mx-auto max-w-full" />
            </DialogContent>
          </Dialog>
        </li>
      ))}
    </ul>
  )
}
