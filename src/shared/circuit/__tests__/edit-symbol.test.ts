import { describe, expect, it } from 'vitest'
import type { PartValue } from '../../item-types'
import { partValue } from '../../item-types'
import { symbolOf } from '../design'
import { addPin, addShape, addUnit, changePin, handlesOf, movePieces, pieceAt, piecesIn, pulled, removePieces, shapeFrom, shownIn, turnPieces, withoutSymbol, withPins } from '../edit-symbol'
import { GRID } from '../symbol'

const part: PartValue = { prefix: 'U', pins: [{ number: '1', name: 'IN', kind: 'input' }, { number: '2', name: 'OUT', kind: 'output' }] }
const own = addPin(part, [0, 5 * GRID * 2]).part
const numbers = (p: PartValue): string[] => symbolOf(p).pins.map((q) => q.pin)

describe('drawing a symbol', () => {
  it('starts from the box that the part had, and can go back to it', () => {
    expect(own.symbol?.pins.slice(0, 2)).toEqual(symbolOf(part).pins)
    expect(own.pins.map((p) => p.number)).toEqual(['1', '2', '3'])
    expect(partValue.safeParse(own).success).toBe(true)
    expect(withoutSymbol(own)).not.toHaveProperty('symbol')
    // A part without its own symbol keeps the box that Shopfloor draws
    expect(withPins(part, part.pins.slice(0, 1))).not.toHaveProperty('symbol')
  })

  it('points a new pin at the body', () => {
    const at = (x: number, y: number): string | undefined => symbolOf(addPin(part, [x, y]).part).pins[2].towards
    expect([at(0, -20 * GRID), at(0, 20 * GRID), at(-20 * GRID, 0), at(20 * GRID, 0)]).toEqual(['down', 'up', 'right', 'left'])
  })

  it('keeps the list of pins and the drawing the same', () => {
    expect(numbers(withPins(own, own.pins.map((p, i) => (i === 1 ? { ...p, number: 'A2' } : p))))).toEqual(['1', 'A2', '3'])
    expect(numbers(withPins(own, own.pins.slice(1)))).toEqual(['2', '3'])
    const more = withPins(own, [...own.pins, { number: '4', name: 'EN', kind: 'input' }])
    expect(numbers(more)).toEqual(['1', '2', '3', '4'])
    expect(new Set(symbolOf(more).pins.map((p) => p.at.join())).size).toBe(4)
    expect(removePieces(more, ['pins 0', 'shapes 0'])).toMatchObject({ pins: [{ number: '2' }, { number: '3' }, { number: '4', name: 'EN' }], symbol: { shapes: [] } })
  })

  it('keeps each pin with its place while a person types a number that another one has', () => {
    const type = (p: PartValue, number: string): PartValue => withPins(p, p.pins.map((q, i) => (i === 2 ? { ...q, number } : q)))
    const typed = ['', '1', '12'].reduce(type, own)
    expect(numbers(typed)).toEqual(['1', '2', '12'])
    expect(symbolOf(typed).pins[2].at).toEqual(symbolOf(own).pins[2].at)
  })

  it('turns a pin around the body', () => {
    const [pin] = symbolOf(part).pins
    const turned = symbolOf(turnPieces(part, ['pins 0'])).pins[0]
    expect(pin.towards).toBe('right')
    expect(turned.towards).toBe('up')
    // The end at the body stays
    expect([turned.at[0], turned.at[1] - turned.length]).toEqual([pin.at[0] + pin.length, pin.at[1]])
    expect(symbolOf([1, 2, 3, 4].reduce((p) => turnPieces(p, ['pins 0']), part)).pins[0]).toEqual(pin)
  })

  it('makes shapes from clicks, and pulls their corners', () => {
    expect(shapeFrom('box', [[4, 4], [0, 0]])).toMatchObject({ from: [0, 0], to: [4, 4] })
    expect(shapeFrom('circle', [[0, 0], [3, 4]])).toMatchObject({ radius: 5 })
    expect(shapeFrom('arc', [[0, 0], [4, 0], [2, 2]])).toMatchObject({ from: [0, 0], through: [2, 2], to: [4, 0] })
    expect(shapeFrom('box', [[0, 0], [4, 0]])).toBeNull()
    const box = shapeFrom('box', [[0, 0], [4, 4]])
    if (box == null) throw new Error('no box')
    expect(handlesOf(box)).toHaveLength(4)
    expect(pulled(box, 1, [6, -2])).toMatchObject({ from: [0, -2], to: [6, 4] })
    expect(pulled(box, 2, [0, 4])).toBeNull()
    // The first and last corner of a closed line are one
    const ring = { kind: 'line' as const, points: [[0, 0], [4, 0], [4, 4], [0, 0]] as [number, number][] }
    expect(pulled(ring, 0, [1, 1])).toMatchObject({ points: [[1, 1], [4, 0], [4, 4], [1, 1]] })
    expect(pulled(ring, 1, [5, 0])).toMatchObject({ points: [[0, 0], [5, 0], [4, 4], [0, 0]] })
  })

  it('finds the smallest thing at a place, and only what this unit shows', () => {
    const { part: more, piece } = addShape(part, { kind: 'circle', at: [0, 0], radius: 1 })
    expect(pieceAt(symbolOf(more), 1, [0, 0], 0.3)).toBe(piece)
    expect(pieceAt(symbolOf(more), 1, [2, 2], 0.3)).toBe('shapes 0')
    expect(piecesIn(symbolOf(more), 1, { left: -2, top: -2, right: 2, bottom: 2 })).toEqual([piece])
    const { part: two, unit } = addUnit(more)
    expect(unit).toBe(2)
    expect(shownIn(symbolOf(two), 2)).toEqual([])
    const second = addPin(two, [0, 0], 2)
    expect(shownIn(symbolOf(second.part), 2)).toEqual([second.piece])
    expect(addUnit(second.part).unit).toBe(3)
    expect(symbolOf(changePin(second.part, second.piece, { unit: undefined })).pins[2]).not.toHaveProperty('unit')
  })

  it('leaves everything as it was when nothing moves', () => {
    expect(movePieces(part, ['pins 0'], [0, 0])).toBe(part)
    expect(symbolOf(movePieces(part, ['pins 0'], [GRID, 0])).pins[1]).toEqual(symbolOf(part).pins[1])
  })
})
