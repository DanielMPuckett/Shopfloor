import * as React from 'react'
import { grown, type Box } from '@shared/circuit/draw'
import type { Point } from '@shared/circuit/symbol'

export interface View {
  /** The position in the top left corner. */
  x: number
  y: number
  /** Pixels for a millimetre. */
  scale: number
}

export interface Viewer {
  size: { w: number; h: number }
  shown: View
  setView: (view: View) => void
  /** The view that shows all of it. */
  fitted: () => View
  zoomAt: (by: number, at: Point) => void
  /** Where a position in the window is on the drawing. */
  placeOf: (e: { clientX: number; clientY: number }) => Point
  /** Moves the view so that a position is in it, away from its edge. */
  bringIn: (at: Point) => void
}

const MOST = 60

/** Which part of a drawing is seen, and how large. The wheel zooms. */
export function useView(svg: React.RefObject<SVGSVGElement>, around: () => Box, { least = 0.25, start = 8 }: { least?: number; start?: number } = {}): Viewer {
  const [size, setSize] = React.useState<{ w: number; h: number }>({ w: 800, h: 600 })
  const [view, setView] = React.useState<View | null>(null)

  const fitted = React.useCallback((): View => {
    const { left, top, right, bottom } = grown(around(), 8)
    const scale = Math.min(start, Math.max(least, Math.min(size.w / (right - left), size.h / (bottom - top))))
    return { scale, x: (left + right) / 2 - size.w / scale / 2, y: (top + bottom) / 2 - size.h / scale / 2 }
  }, [around, size, least, start])
  const shown = view ?? fitted()
  const { scale } = shown

  React.useLayoutEffect(() => {
    const element = svg.current
    if (element == null) return
    const measure = (): void => {
      const { width, height } = element.getBoundingClientRect()
      if (width > 0 && height > 0) setSize({ w: width, h: height })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [svg])

  const zoomAt = (by: number, [px, py]: Point): void =>
    setView((now) => {
      const from = now ?? shown
      const next = Math.min(MOST, Math.max(least, from.scale * by))
      return { scale: next, x: from.x + px / from.scale - px / next, y: from.y + py / from.scale - py / next }
    })
  const zoomRef = React.useRef(zoomAt)
  zoomRef.current = zoomAt
  React.useEffect(() => {
    const element = svg.current
    // React's own wheel events can't stop the page from scrolling
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const { left, top } = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
      zoomRef.current(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), [e.clientX - left, e.clientY - top])
    }
    element?.addEventListener('wheel', onWheel, { passive: false })
    return () => element?.removeEventListener('wheel', onWheel)
  }, [svg])

  return {
    size,
    shown,
    setView,
    fitted,
    zoomAt,
    placeOf: (e) => {
      const { left = 0, top = 0 } = svg.current?.getBoundingClientRect() ?? {}
      return [shown.x + (e.clientX - left) / scale, shown.y + (e.clientY - top) / scale]
    },
    bringIn: (at) => {
      const [w, h] = [size.w / scale, size.h / scale]
      const edge = Math.min(w, h) / 10
      const x = at[0] < shown.x + edge ? at[0] - edge : at[0] > shown.x + w - edge ? at[0] + edge - w : shown.x
      const y = at[1] < shown.y + edge ? at[1] - edge : at[1] > shown.y + h - edge ? at[1] + edge - h : shown.y
      if (x !== shown.x || y !== shown.y) setView({ scale, x, y })
    }
  }
}
