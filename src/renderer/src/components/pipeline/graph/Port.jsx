import * as React from 'react';
import { T, portMeta } from './tokens';
export function GraphPort({ side, index, total, port, size, nodeName, onClick, highlighted }) {
    const meta = portMeta(port.type);
    const spacing = size / (total + 1);
    const top = spacing * (index + 1) - 7;
    // Input ports are diamonds, output ports are circles — a non-colour cue
    // for direction, alongside the type abbreviation printed inside the port.
    const shape = side === 'in'
        ? { transform: 'translate(-50%, -50%) rotate(45deg)', borderRadius: 2 }
        : { transform: 'translate(-50%, -50%)', borderRadius: '50%' };
    return (<button type="button" onClick={onClick != null
            ? (e) => {
                e.stopPropagation();
                onClick();
            }
            : undefined} title={`${port.type}${port.maxItems !== 1 ? ' (many)' : ''}`} aria-label={`${side === 'in' ? 'Input' : 'Output'} port on ${nodeName}: ${port.type}`} style={{
            position: 'absolute',
            left: side === 'in' ? 0 : size,
            top,
            width: 15,
            height: 15,
            border: `2px solid ${highlighted ? T.ink : meta.color}`,
            background: T.floor,
            color: meta.color,
            fontSize: 7,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: onClick ? 'crosshair' : 'default',
            fontFamily: T.mono,
            padding: 0,
            boxShadow: highlighted ? `0 0 0 3px ${T.ink}44` : undefined,
            ...shape
        }}>
      <span style={{ transform: side === 'in' ? 'rotate(-45deg)' : undefined }}>{meta.label}</span>
    </button>);
}
