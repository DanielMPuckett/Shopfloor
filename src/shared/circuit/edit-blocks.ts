import { blockNames, sideOf, withPin, type Side } from './blocks'
import { contains, emptySheet, withSheet, type Block, type CircuitDesign } from './design'
import { withBlocks, type Placed } from './edit'
import { freeId, idsOn, labelUses } from './refs'
import { GRID, tidy, type Point } from './symbol'

const WIDE = 20 * GRID
const LEAST = 4 * GRID

/** The name of a sheet in the file: unlike any other. */
function sheetIdFor({ sheets }: CircuitDesign, name: string): string {
  const words = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'sheet'
  let id = words
  for (let n = 2; sheets[id] != null; n++) id = `${words}-${n}`
  return id
}

/** The sheets that a block on this sheet can show. One that shows this sheet itself would never end. */
export const sheetsToShow = ({ sheets }: CircuitDesign, sheetId: string): string[] => Object.keys(sheets).filter((id) => id !== 'main' && id !== sheetId && !contains(sheets, id, sheetId))

/** Shows a sheet as a block of another one. Without `sheet`, it makes a new and empty sheet for it. */
export function addBlock(design: CircuitDesign, sheetId: string, { name, sheet: shown }: { name: string; sheet?: string }, at: Point): Placed {
  const inside = shown ?? sheetIdFor(design, name)
  const next = shown == null ? { ...design, sheets: { ...design.sheets, [inside]: emptySheet(name) } } : design
  const id = freeId(idsOn(next.sheets[sheetId]))
  let block: Block = { id, sheet: inside, name, at, size: [WIDE, 8 * GRID], pins: [] }
  for (const pin of blockNames(next.sheets[inside])) block = withPin(block, pin)
  return { design: labelUses(withSheet(next, sheetId, (s) => ({ ...s, blocks: [...s.blocks, block] }))), things: [`blocks ${id}`] }
}

const change = (design: CircuitDesign, sheetId: string, id: string, next: (block: Block) => Block): CircuitDesign => withBlocks(design, sheetId, design.sheets[sheetId].blocks.map((b) => (b.id === id ? next(b) : b)))

export const renameBlock = (design: CircuitDesign, sheetId: string, id: string, name: string): CircuitDesign => withSheet(design, sheetId, (s) => ({ ...s, blocks: s.blocks.map((b) => (b.id === id ? { ...b, name } : b)) }))
export const renameSheet = (design: CircuitDesign, sheetId: string, name: string): CircuitDesign => withSheet(design, sheetId, (s) => ({ ...s, name }))

/** Its pins on the right and at the bottom stay on its edge. */
export const resizeBlock = (design: CircuitDesign, sheetId: string, id: string, [w, h]: Point): CircuitDesign =>
  change(design, sheetId, id, (block) => {
    const [x, y] = block.at
    const beside = block.pins.filter((pin) => sideOf(block, pin) != null).map((pin) => pin.at[1] - y)
    const size: Point = [Math.max(LEAST, w), Math.max(LEAST, h, ...beside)]
    const [right, bottom] = [tidy(x + block.size[0]), tidy(y + block.size[1])]
    return { ...block, size, pins: block.pins.map((pin) => ({ ...pin, at: [pin.at[0] === right ? tidy(x + size[0]) : Math.min(pin.at[0], tidy(x + size[0])), pin.at[1] === bottom && pin.at[0] !== x && pin.at[0] !== right ? tidy(y + size[1]) : pin.at[1]] })) }
  })

/** Puts a pin on the other side, or one place higher or lower, where it changes places with what is there. */
export const moveBlockPin = (design: CircuitDesign, sheetId: string, id: string, name: string, to: Side | 'up' | 'down'): CircuitDesign =>
  change(design, sheetId, id, (block) => {
    const pin = block.pins.find((p) => p.name === name)
    if (pin == null) return block
    if (to === 'left' || to === 'right') {
      if (sideOf(block, pin) === to) return block
      const moved = withPin({ ...block, pins: block.pins.filter((p) => p !== pin) }, pin, to)
      const at = moved.pins[moved.pins.length - 1].at
      return { ...block, size: moved.size, pins: block.pins.map((p) => (p === pin ? { ...p, at } : p)) }
    }
    const y = tidy(pin.at[1] + (to === 'up' ? -2 : 2) * GRID)
    if (y <= block.at[1] || y >= tidy(block.at[1] + block.size[1])) return block
    return { ...block, pins: block.pins.map((p) => (p === pin ? { ...p, at: [p.at[0], y] } : p.at[0] === pin.at[0] && p.at[1] === y ? { ...p, at: pin.at } : p)) }
  })
