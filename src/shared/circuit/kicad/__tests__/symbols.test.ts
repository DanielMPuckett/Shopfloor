import { describe, expect, it } from 'vitest'
import { partValue } from '../../../item-types'
import { readSymbolLibrary } from '../symbols'

const LIBRARY = `(kicad_symbol_lib (version 20251024) (generator "test")
  (symbol "Sensor" (pin_names (offset 1))
    (property "Reference" "U" (at 0 0 0)) (property "Value" "Sensor" (at 0 0 0)) (property "Footprint" "" (at 0 0 0))
    (property "Description" "Measures" (at 0 0 0))
    (symbol "Sensor_0_1" (rectangle (start -5.08 5.08) (end 5.08 -5.08) (stroke (width 0.254)) (fill (type background))))
    (symbol "Sensor_1_1"
      (pin power_in line (at 0 7.62 270) (length 2.54) (name "VCC") (number "1"))
      (pin output line (at 7.62 0 180) (length 2.54) (name "OUT") (number "2"))))
  (symbol "Sensor-B" (extends "Sensor")
    (property "Value" "Sensor-B" (at 0 0 0)) (property "Description" "Measures better" (at 0 0 0)))
  (symbol "Logo" (property "Reference" "#LOGO" (at 0 0 0)) (symbol "Logo_0_1" (circle (center 0 0) (radius 1)))))`

describe('symbol libraries of KiCad', () => {
  it('reads each symbol, also one that builds on another', () => {
    const [sensor, better, ...rest] = readSymbolLibrary(LIBRARY)
    expect(rest).toEqual([])
    expect(partValue.safeParse(sensor.value).success).toBe(true)
    expect(sensor).toMatchObject({ name: 'Sensor', value: { prefix: 'U', pins: [{ number: '1', name: 'VCC', kind: 'power-in' }, { number: '2', name: 'OUT', kind: 'output' }], fields: { Description: 'Measures' } } })
    expect(better).toMatchObject({ name: 'Sensor-B', value: { value: 'Sensor-B', prefix: 'U', fields: { Description: 'Measures better' } } })
    expect(better.value.symbol).toEqual(sensor.value.symbol)
    // It needs neither a footprint nor a model
    expect(sensor.value).not.toHaveProperty('footprint')
  })

  it('says what is wrong with a file', () => {
    expect(() => readSymbolLibrary('(kicad_sch)')).toThrow(/not a symbol library/)
    expect(() => readSymbolLibrary('(kicad_symbol_lib (symbol "A" (extends "B")))')).toThrow('The symbol A builds on B, which isn\'t in this file.')
    expect(() => readSymbolLibrary('(kicad_symbol_lib (symbol "A" (extends "B")) (symbol "B" (extends "A")))')).toThrow(/builds on/)
  })
})
