import type { Block, CircuitDesign, NetLabel, Sheet } from './design'
import { GRID, tidy, type Point } from './symbol'

// ---------------------------------------------------------------------------
// The pins of blocks. A block has one for each name on its sheet that leads to
// the block, on whatever sheet it is shown.
// ---------------------------------------------------------------------------

const PITCH = 2 * GRID
export type Side = 'left' | 'right'

/** The names on a sheet that lead to its block, each once. */
export function blockNames(sheet: Sheet): Array<Pick<NetLabel, 'name' | 'signal'>> {
  const names = new Map<string, Pick<NetLabel, 'name' | 'signal'>>()
  for (const { reach, name, signal } of sheet.labels) if (reach === 'block' && !names.has(name)) names.set(name, { name, ...(signal != null ? { signal } : {}) })
  return [...names.values()]
}

export const sideOf = ({ at, size }: Block, pin: Block['pins'][number]): Side | null => (pin.at[0] === at[0] ? 'left' : pin.at[0] === tidy(at[0] + size[0]) ? 'right' : null)

/** A block with one more pin, on the next free place of a side. It gets higher when it is full. */
export function withPin(block: Block, { name, signal }: Pick<NetLabel, 'name' | 'signal'>, side: Side = signal === 'output' ? 'right' : 'left'): Block {
  const x = side === 'left' ? block.at[0] : tidy(block.at[0] + block.size[0])
  const taken = new Set(block.pins.filter((pin) => pin.at[0] === x).map((pin) => pin.at[1]))
  let y = tidy(block.at[1] + PITCH)
  while (taken.has(y)) y = tidy(y + PITCH)
  const at: Point = [x, y]
  return { ...block, size: [block.size[0], Math.max(block.size[1], tidy(y + PITCH - block.at[1]))], pins: [...block.pins, { name, at, ...(signal != null ? { signal } : {}) }] }
}

/** Gives every block of a sheet the pins that its names ask for, when those names changed. */
export function followLabels(before: Sheet, design: CircuitDesign, sheetId: string, renamed?: { from: string; to: string }): CircuitDesign {
  const [old, now] = [blockNames(before), blockNames(design.sheets[sheetId])]
  if (JSON.stringify(old) === JSON.stringify(now)) return design
  const gone = new Set(old.map((n) => n.name).filter((name) => !now.some((n) => n.name === name)))
  const follow = (block: Block): Block => {
    if (block.sheet !== sheetId) return block
    const known = new Set(old.map((n) => n.name))
    let next = block
    if (renamed != null && gone.has(renamed.from) && !known.has(renamed.to)) {
      // Its wires stay on it
      next = { ...next, pins: next.pins.map((pin) => (pin.name === renamed.from ? { ...pin, name: renamed.to } : pin)) }
    }
    const pins = next.pins.filter((pin) => !gone.has(pin.name)).map((pin) => {
      const label = now.find((n) => n.name === pin.name)
      if (label == null || label.signal === pin.signal) return pin
      const { signal: _old, ...rest } = pin
      return { ...rest, ...(label.signal != null ? { signal: label.signal } : {}) }
    })
    next = { ...next, pins }
    for (const name of now) if (!next.pins.some((pin) => pin.name === name.name)) next = withPin(next, name)
    return next
  }
  return { ...design, sheets: Object.fromEntries(Object.entries(design.sheets).map(([id, sheet]) => [id, sheet.blocks.some((b) => b.sheet === sheetId) ? { ...sheet, blocks: sheet.blocks.map(follow) } : sheet])) }
}
