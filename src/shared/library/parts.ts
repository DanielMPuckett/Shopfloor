import type { PartPin, PartValue } from '../item-types'
import type { BuiltInEntry } from './kinds'

type Pins = Array<[number: string, name: string, kind: PartPin['kind']]>

const part = (id: string, name: string, value: string, prefix: string, pins: Pins): BuiltInEntry<PartValue> => ({
  id,
  name,
  version: 1,
  value: { value, prefix, pins: pins.map(([number, pinName, kind]) => ({ number, name: pinName, kind })) }
})

const TWO_ENDS: Pins = [['1', '', 'passive'], ['2', '', 'passive']]

/** The parts that come with Shopfloor. A change to one needs a higher version. */
export const BUILT_IN_PARTS: readonly BuiltInEntry<PartValue>[] = [
  part('resistor', 'Resistor', '10 kΩ', 'R', TWO_ENDS),
  part('capacitor', 'Capacitor', '100 nF', 'C', TWO_ENDS),
  part('inductor', 'Inductor', '10 µH', 'L', TWO_ENDS),
  part('diode', 'Diode', '1N4148', 'D', [['1', 'K', 'passive'], ['2', 'A', 'passive']]),
  part('led', 'LED', 'Green', 'D', [['1', 'K', 'passive'], ['2', 'A', 'passive']]),
  part('push-button', 'Push button', 'Normally open', 'SW', TWO_ENDS),
  part('npn-transistor', 'NPN transistor', '2N3904', 'Q', [['1', 'E', 'passive'], ['2', 'B', 'input'], ['3', 'C', 'passive']]),
  part('n-mosfet', 'N-channel MOSFET', '2N7002', 'Q', [['1', 'G', 'input'], ['2', 'S', 'passive'], ['3', 'D', 'passive']]),
  part('voltage-regulator', 'Voltage regulator', '3.3 V', 'U', [['1', 'Ground', 'power-in'], ['2', 'Out', 'power-out'], ['3', 'In', 'power-in']]),
  part('sensor-analog', 'Three-pin sensor', 'Analog', 'U', [['1', 'Supply', 'power-in'], ['2', 'Ground', 'power-in'], ['3', 'Signal', 'output']]),
  part('sensor-clock-data', 'Four-pin sensor', 'Clock and data', 'U', [['1', 'Supply', 'power-in'], ['2', 'Ground', 'power-in'], ['3', 'Clock', 'input'], ['4', 'Data', 'bidirectional']]),
  part('connector-2', 'Connector, 2 pins', '', 'J', TWO_ENDS),
  part('connector-4', 'Connector, 4 pins', '', 'J', [['1', '', 'passive'], ['2', '', 'passive'], ['3', '', 'passive'], ['4', '', 'passive']])
]
