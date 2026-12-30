import { describe, expect, it } from 'vitest'
import { checkWiring } from '@shared/circuit/check'
import { emptyDesign, type CircuitDesign, type Sheet } from '@shared/circuit/design'
import { BUILT_IN_PARTS } from '@shared/library/parts'
import { schematicFirstCircuit, type SchematicLessonState } from '../schematic'

type Wire = Sheet['wires'][number]
/** The battery stands on the left, the resistor in the middle, and the LED on the right. All on the grid of 1.27 mm. */
const PARTS = [['BT1', 'battery', 0], ['R1', 'resistor', 20.32], ['D1', 'led', 40.64]] as const
const PLUS: [number, number] = [0, -5.08], MINUS: [number, number] = [0, 5.08], R_TOP: [number, number] = [20.32, -3.81], R_LOW: [number, number] = [20.32, 3.81], NARROW: [number, number] = [36.83, 0], WIDE: [number, number] = [44.45, 0]
const RIGHT: Wire[] = [[PLUS, R_TOP], [R_LOW, WIDE], [NARROW, MINUS]]

function state(wires: Wire[], value?: string): SchematicLessonState {
  const empty = emptyDesign('Lamp')
  const library = { part: Object.fromEntries(BUILT_IN_PARTS.filter((p) => PARTS.some(([, id]) => id === p.id)).map(({ id, name, version, value: part }) => [id, { name, version, value: part }])) }
  const parts = PARTS.map(([ref, part, x]) => ({ id: ref, ref, part, at: [x, 0] as [number, number], ...(ref === 'R1' && value != null ? { value } : {}) }))
  const design = { ...empty, library, sheets: { main: { ...empty.sheets.main, parts, wires } } } as CircuitDesign
  return { design, problems: checkWiring(design) }
}
function isDone(title: string, now: SchematicLessonState): boolean {
  const step = schematicFirstCircuit.steps.find((s) => s.title === title)
  if (step?.done == null) throw new Error(`No step “${title}” that checks something`)
  return step.done(now, {})
}

describe('the first lesson of the Schematic editor', () => {
  it('sees the two wires, whichever end of the resistor comes first', () => {
    expect(isDone('Draw two wires', state(RIGHT.slice(0, 1)))).toBe(false)
    expect(isDone('Draw two wires', state(RIGHT.slice(0, 2)))).toBe(true)
    expect(isDone('Draw two wires', state([[PLUS, R_LOW], [R_TOP, WIDE]]))).toBe(true)
  })
  it('finds the mistake with the real check, and only a closed circle repairs it', () => {
    const open = state(RIGHT.slice(0, 2))
    expect(isDone('Something is wrong', { design: open.design })).toBe(false)
    expect(isDone('Something is wrong', open)).toBe(true)
    expect(isDone('Repair it', open)).toBe(false)
    expect(isDone('Something is wrong', state(RIGHT))).toBe(false)
    expect(isDone('Repair it', state(RIGHT))).toBe(true)
  })
  it('does not accept an LED that is the wrong way round, or a wire past a part', () => {
    expect(isDone('Repair it', state([[PLUS, R_TOP], [R_LOW, NARROW], [WIDE, MINUS]]))).toBe(false)
    expect(isDone('Repair it', state([...RIGHT, [R_TOP, R_LOW]]))).toBe(false)
  })
  it('takes 100 ohms in the ways people write it', () => {
    for (const value of ['100', '100 Ω', '100 ohm', '100R']) expect(isDone('Protect the LED', state([], value)), value).toBe(true)
    for (const value of ['10 kΩ', '100k', '1000']) expect(isDone('Protect the LED', state([], value)), value).toBe(false)
  })
})
