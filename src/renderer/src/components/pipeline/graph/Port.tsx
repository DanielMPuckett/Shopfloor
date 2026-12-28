import * as React from 'react'
import type { Port as PortSpec } from '@shared/pipeline-types'
import { itemTypeInfo } from '@components/items/itemTypes'
import { portOffset } from './shapes'
import { T, alpha } from './tokens'

export function GraphPort({
  side,
  index,
  total,
  port,
  size,
  nodeName,
  onClick,
  highlighted,
  manyIntoOneCount
}: {
  side: 'in' | 'out'
  index: number
  total: number
  port: PortSpec
  size: number
  nodeName: string
  onClick?: () => void
  highlighted?: boolean
  /** M2-07: live incoming-edge count when this (single-item) input port is fed by more than one edge at once. Renders the amber "needs you" count badge, top-left — the node's run-state lamp already owns top-right (see GraphCanvas.tsx). */
  manyIntoOneCount?: number
}): React.JSX.Element {
  const { icon: Icon, label } = itemTypeInfo(port.type)
  const top = portOffset(size, index, total)
  // Input ports are diamonds, output ports are circles — a non-colour cue
  // for direction, alongside the type's icon inside the port.
  const shape: React.CSSProperties =
    side === 'in'
      ? { transform: 'translate(-50%, -50%) rotate(45deg)', borderRadius: 2 }
      : { transform: 'translate(-50%, -50%)', borderRadius: '50%' }
  return (
    <button
      type="button"
      onClick={
        onClick != null
          ? (e) => {
              e.stopPropagation()
              onClick()
            }
          : undefined
      }
      title={`${label}${port.maxItems !== 1 ? ' (many)' : ''}`}
      aria-label={`${side === 'in' ? 'Input' : 'Output'} port on ${nodeName}: ${port.type}`}
      style={{
        position: 'absolute',
        left: side === 'in' ? 0 : size,
        top,
        width: 20,
        height: 20,
        border: `2px solid ${highlighted ? T.ink : T.muted}`,
        background: T.floor,
        color: T.muted,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: onClick ? 'crosshair' : 'default',
        padding: 0,
        boxShadow: highlighted ? `0 0 0 3px ${alpha(T.ink, 27)}` : undefined,
        ...shape
      }}
    >
      <Icon size={11} aria-hidden="true" style={{ transform: side === 'in' ? 'rotate(-45deg)' : undefined }} />
      {manyIntoOneCount != null && manyIntoOneCount > 1 && (
        <div
          title={`${manyIntoOneCount} items wired into this port at once`}
          style={{
            position: 'absolute',
            top: -8,
            left: -8,
            transform: 'rotate(-45deg)',
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: T.needsYou,
            color: T.floor,
            border: `2px solid ${T.floor}`,
            fontFamily: T.font,
            fontWeight: 700,
            fontSize: 'var(--text-2xs)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          {manyIntoOneCount}
        </div>
      )}
    </button>
  )
}
