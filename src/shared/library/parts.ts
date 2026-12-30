import type { PartPin, PartValue } from '../item-types'
import type { PartSymbol, Point, SymbolPin, SymbolShape } from '../circuit/symbol'
import type { BuiltInEntry } from './kinds'

type Pins = Array<[number: string, name: string, kind: PartPin['kind']]>

const part = (id: string, name: string, value: string, prefix: string, pins: Pins, symbol?: PartSymbol, version = 1): BuiltInEntry<PartValue> => ({
  id,
  name,
  version,
  value: { value, prefix, pins: pins.map(([number, pinName, kind]) => ({ number, name: pinName, kind })), ...(symbol != null ? { symbol } : {}) }
})

// ---------------------------------------------------------------------------
// Symbols, in millimetres. Pins end on the grid of 1.27.
// ---------------------------------------------------------------------------

const pin = (number: string, x: number, y: number, towards: SymbolPin['towards'], length: number): SymbolPin => ({ pin: number, at: [x, y], towards, length })
const line = (points: Point[], look: { width?: number; fill?: 'line' | 'paper' } = {}): SymbolShape => ({ kind: 'line', points, ...look })
const box = (from: Point, to: Point): SymbolShape => ({ kind: 'box', from, to, fill: 'paper' })
const circle = (at: Point, radius: number, fill?: 'line' | 'paper'): SymbolShape => ({ kind: 'circle', at, radius, ...(fill != null ? { fill } : {}) })
/** Without the names and numbers of pins, where the drawing says it all. */
const plain = (pins: SymbolPin[], shapes: SymbolShape[]): PartSymbol => ({ pins, shapes, hide: ['numbers', 'names'] })
/** A part with one end at the top and one at the bottom. */
const upright = (body: number, shapes: SymbolShape[]): PartSymbol => plain([pin('1', 0, -3.81, 'down', 3.81 - body), pin('2', 0, 3.81, 'up', 3.81 - body)], shapes)

const TWO_ENDS: Pins = [['1', '', 'passive'], ['2', '', 'passive']]

const RESISTOR = upright(2.54, [box([-1.016, -2.54], [1.016, 2.54])])
const CAPACITOR = upright(0.762, [line([[-2.032, -0.762], [2.032, -0.762]], { width: 0.5 }), line([[-2.032, 0.762], [2.032, 0.762]], { width: 0.5 })])
const POLARISED = upright(0.762, [
  line([[-2.032, -0.762], [2.032, -0.762]], { width: 0.5 }),
  { kind: 'arc', from: [-2.032, 1.27], through: [0, 0.762], to: [2.032, 1.27], width: 0.5 },
  line([[-1.8, -2.4], [-1.8, -1.4]]),
  line([[-2.3, -1.9], [-1.3, -1.9]])
])
const INDUCTOR = upright(2.54, [-2.54, -1.27, 0, 1.27].map((y) => ({ kind: 'arc', from: [0, y], through: [0.635, y + 0.635], to: [0, y + 1.27] }) as const))

const ANODE_RIGHT = [pin('1', -3.81, 0, 'right', 2.54), pin('2', 3.81, 0, 'left', 2.54)]
const TRIANGLE = [line([[1.27, -1.27], [1.27, 1.27], [-1.27, 0], [1.27, -1.27]], { fill: 'paper' }), line([[-1.27, 0], [1.27, 0]])]
const BAR = line([[-1.27, -1.27], [-1.27, 1.27]])
const arrow = ([x, y]: Point, [dx, dy]: Point): SymbolShape[] => {
  const [tx, ty] = [x + dx, y + dy]
  const long = Math.hypot(dx, dy)
  const [ux, uy] = [(dx / long) * 0.7, (dy / long) * 0.7]
  const r = (n: number): number => Math.round(n * 1000) / 1000
  return [line([[x, y], [tx, ty]]), line([[tx, ty], [r(tx - ux - uy * 0.5), r(ty - uy + ux * 0.5)], [r(tx - ux + uy * 0.5), r(ty - uy - ux * 0.5)], [tx, ty]], { fill: 'line', width: 0.1 })]
}

/** Base on the left, collector above, emitter below. */
const transistor = (isPnp: boolean): PartSymbol =>
  plain(
    [pin(isPnp ? '3' : '1', 2.54, 5.08, 'up', 2.54), pin('2', -5.08, 0, 'right', 5.715), pin(isPnp ? '1' : '3', 2.54, -5.08, 'down', 2.54)],
    [
      circle([1.27, 0], 2.8194, 'paper'),
      line([[0.635, -1.905], [0.635, 1.905]], { width: 0.5 }),
      line([[0.635, -0.635], [2.54, -2.54]]),
      line([[0.635, 0.635], [2.54, 2.54]]),
      ...(isPnp ? arrow([2.2, -2.2], [-0.9, 0.9]) : arrow([1.1, 1.1], [1.1, 1.1]))
    ]
  )

/** Gate on the left, drain above, source below. For the P channel, the source is above. */
const mosfet = (isP: boolean): PartSymbol =>
  plain(
    [pin('1', -5.08, 0, 'right', 5.334), pin('2', 2.54, isP ? -5.08 : 5.08, isP ? 'down' : 'up', 2.54), pin('3', 2.54, isP ? 5.08 : -5.08, isP ? 'up' : 'down', 2.54)],
    [
      circle([1.27, 0], 2.8194, 'paper'),
      line([[0.254, -1.905], [0.254, 1.905]]),
      ...[-1.778, 0, 1.778].map((y) => line([[0.762, y - 0.508], [0.762, y + 0.508]], { width: 0.4 })),
      line([[0.762, -1.778], [2.54, -1.778], [2.54, -2.54]]),
      line([[0.762, 1.778], [2.54, 1.778], [2.54, 2.54]]),
      line([[2.54, 0], [2.54, isP ? -1.778 : 1.778]]),
      ...(isP ? arrow([0.762, 0], [1.778, 0]) : arrow([2.54, 0], [-1.6, 0])),
      ...(isP ? [] : [line([[0.762, 0], [1.2, 0]])])
    ]
  )

const connector = (count: number): PartSymbol => {
  const top = -Math.floor((count - 1) / 2) * 2.54
  const ys = Array.from({ length: count }, (_, i) => top + i * 2.54)
  return {
    pins: ys.map((y, i) => pin(String(i + 1), -5.08, y, 'right', 3.81)),
    shapes: [box([-1.27, top - 1.27], [1.27, top + (count - 1) * 2.54 + 1.27]), ...ys.map((y) => line([[-1.27, y], [0, y]], { width: 0.5 }))],
    hide: ['names']
  }
}
const ends = (count: number): Pins => Array.from({ length: count }, (_, i) => [String(i + 1), '', 'passive'])

const CONTACTS = [pin('1', -5.08, 0, 'right', 2.54), pin('2', 5.08, 0, 'left', 2.54)]
const DOTS = [circle([-2.032, 0], 0.508), circle([2.032, 0], 0.508)]

/** A name that connects all its places in the drawing. It isn't a part that somebody buys. */
const supply = (id: string, name: string, value: string, symbol: PartSymbol): BuiltInEntry<PartValue> => ({
  id,
  name,
  version: 1,
  value: { value, supply: 'everywhere', pins: [{ number: '1', name: '', kind: 'power-in' }], symbol }
})
const GROUND: PartSymbol = plain([pin('1', 0, 0, 'down', 1.27)], [line([[-1.27, 1.27], [1.27, 1.27]]), line([[-0.8, 1.8], [0.8, 1.8]]), line([[-0.3, 2.33], [0.3, 2.33]])])
const VOLTAGE: PartSymbol = plain([pin('1', 0, 0, 'up', 2.54)], [line([[-0.762, -1.27], [0, -2.54], [0.762, -1.27]])])

/** The parts that come with Shopfloor. A change to one needs a higher version. */
export const BUILT_IN_PARTS: readonly BuiltInEntry<PartValue>[] = [
  part('resistor', 'Resistor', '10 kΩ', 'R', TWO_ENDS, RESISTOR, 2),
  part('potentiometer', 'Potentiometer', '10 kΩ', 'RV', [['1', '', 'passive'], ['2', '', 'passive'], ['3', '', 'passive']], {
    pins: [pin('1', 0, -3.81, 'down', 1.27), pin('2', 3.81, 0, 'left', 1.27), pin('3', 0, 3.81, 'up', 1.27)],
    shapes: [...RESISTOR.shapes, ...arrow([2.54, 0], [-1.524, 0])],
    hide: ['names']
  }),
  part('capacitor', 'Capacitor', '100 nF', 'C', TWO_ENDS, CAPACITOR, 2),
  part('capacitor-polarised', 'Capacitor with + and −', '10 µF', 'C', [['1', '+', 'passive'], ['2', '−', 'passive']], POLARISED),
  part('inductor', 'Inductor', '10 µH', 'L', TWO_ENDS, INDUCTOR, 2),
  part('diode', 'Diode', '1N4148', 'D', [['1', 'K', 'passive'], ['2', 'A', 'passive']], plain(ANODE_RIGHT, [...TRIANGLE, BAR]), 2),
  part('zener-diode', 'Zener diode', '3.3 V', 'D', [['1', 'K', 'passive'], ['2', 'A', 'passive']], plain(ANODE_RIGHT, [...TRIANGLE, line([[-0.762, -1.27], [-1.27, -1.27], [-1.27, 1.27], [-1.778, 1.27]])])),
  part('led', 'LED', 'Green', 'D', [['1', 'K', 'passive'], ['2', 'A', 'passive']], plain(ANODE_RIGHT, [...TRIANGLE, BAR, ...arrow([-0.4, -1.6], [-1.3, -1.3]), ...arrow([0.8, -1.6], [-1.3, -1.3])]), 2),
  part('push-button', 'Push button', 'Normally open', 'SW', TWO_ENDS, plain(CONTACTS, [...DOTS, line([[-2.54, -1.27], [2.54, -1.27]]), line([[0, -1.27], [0, -3.048]])]), 2),
  part('switch', 'Switch', 'On and off', 'SW', TWO_ENDS, plain(CONTACTS, [...DOTS, line([[-1.6, -0.25], [1.8, -1.6]])])),
  part('fuse', 'Fuse', '500 mA', 'F', TWO_ENDS, upright(2.54, [...RESISTOR.shapes, line([[0, -2.54], [0, 2.54]])])),
  part('battery', 'Battery', '3 V', 'BT', [['1', '+', 'passive'], ['2', '−', 'passive']], plain(
    [pin('1', 0, -5.08, 'down', 3.302), pin('2', 0, 5.08, 'up', 3.302)],
    [line([[-2.032, -1.778], [2.032, -1.778]]), line([[-1.016, -0.762], [1.016, -0.762]], { width: 0.6 }), line([[-2.032, 0.762], [2.032, 0.762]]), line([[-1.016, 1.778], [1.016, 1.778]], { width: 0.6 }), line([[0, -0.4], [0, 0.4]]), line([[1.3, -3], [2.3, -3]]), line([[1.8, -3.5], [1.8, -2.5]])]
  )),
  part('crystal', 'Crystal', '16 MHz', 'Y', TWO_ENDS, plain(
    [pin('1', -3.81, 0, 'right', 1.905), pin('2', 3.81, 0, 'left', 1.905)],
    [line([[-1.905, -1.27], [-1.905, 1.27]]), box([-1.143, -2.54], [1.143, 2.54]), line([[1.905, -1.27], [1.905, 1.27]])]
  )),
  part('npn-transistor', 'NPN transistor', '2N3904', 'Q', [['1', 'E', 'passive'], ['2', 'B', 'input'], ['3', 'C', 'passive']], transistor(false), 2),
  part('pnp-transistor', 'PNP transistor', '2N3906', 'Q', [['1', 'E', 'passive'], ['2', 'B', 'input'], ['3', 'C', 'passive']], transistor(true)),
  part('n-mosfet', 'N-channel MOSFET', '2N7002', 'Q', [['1', 'G', 'input'], ['2', 'S', 'passive'], ['3', 'D', 'passive']], mosfet(false), 2),
  part('p-mosfet', 'P-channel MOSFET', 'BSS84', 'Q', [['1', 'G', 'input'], ['2', 'S', 'passive'], ['3', 'D', 'passive']], mosfet(true)),
  part('op-amp', 'Op amp', '', 'U', [['1', '+', 'input'], ['2', '−', 'input'], ['3', '', 'output'], ['4', 'V+', 'power-in'], ['5', 'V−', 'power-in']], {
    pins: [pin('1', -7.62, -2.54, 'right', 2.54), pin('2', -7.62, 2.54, 'right', 2.54), pin('3', 7.62, 0, 'left', 2.54), pin('4', -2.54, -7.62, 'down', 3.81), pin('5', -2.54, 7.62, 'up', 3.81)],
    shapes: [line([[-5.08, -5.08], [5.08, 0], [-5.08, 5.08], [-5.08, -5.08]], { fill: 'paper' })],
    nameGap: 0.3
  }),
  part('voltage-regulator', 'Voltage regulator', '3.3 V', 'U', [['1', 'Ground', 'power-in'], ['2', 'Out', 'power-out'], ['3', 'In', 'power-in']], {
    pins: [pin('3', -7.62, 0, 'right', 2.54), pin('1', 0, 7.62, 'up', 2.54), pin('2', 7.62, 0, 'left', 2.54)],
    shapes: [box([-5.08, -2.54], [5.08, 5.08])]
  }, 2),
  part('sensor-analog', 'Three-pin sensor', 'Analog', 'U', [['1', 'Supply', 'power-in'], ['2', 'Ground', 'power-in'], ['3', 'Signal', 'output']]),
  part('sensor-clock-data', 'Four-pin sensor', 'Clock and data', 'U', [['1', 'Supply', 'power-in'], ['2', 'Ground', 'power-in'], ['3', 'Clock', 'input'], ['4', 'Data', 'bidirectional']]),
  part('connector-2', 'Connector, 2 pins', '', 'J', ends(2), connector(2), 2),
  part('connector-4', 'Connector, 4 pins', '', 'J', ends(4), connector(4), 2),
  part('connector-6', 'Connector, 6 pins', '', 'J', ends(6), connector(6)),
  part('connector-8', 'Connector, 8 pins', '', 'J', ends(8), connector(8)),
  supply('ground', 'Ground', 'GND', GROUND),
  supply('supply-3v3', 'Supply, 3.3 V', '+3V3', VOLTAGE),
  supply('supply-5v', 'Supply, 5 V', '+5V', VOLTAGE),
  {
    // Tells the wiring check that power comes in here, where the drawing can't show it
    id: 'power-source',
    name: 'Power comes in here',
    version: 1,
    value: { value: 'Power in', supply: 'sheet', pins: [{ number: '1', name: '', kind: 'power-out' }], symbol: plain([pin('1', 0, 0, 'up', 1.27)], [line([[0, -1.27], [-1.016, -1.905], [0, -2.54], [1.016, -1.905], [0, -1.27]])]) }
  }
]
