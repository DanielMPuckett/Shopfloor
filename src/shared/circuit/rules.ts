import type { PIN_KINDS } from '../item-types'

export type Severity = 'error' | 'warning'
type PinKind = (typeof PIN_KINDS)[number]

/** What the wiring check looks for. `kicad` is the name of the same rule in a KiCad project. */
export const CHECK_RULES = {
  'open-pin': { name: 'Pin without a connection', severity: 'error', kicad: 'pin_not_connected' },
  'no-signal': { name: 'Input without a signal', severity: 'error', kicad: 'pin_not_driven' },
  'no-power': { name: 'Missing power', severity: 'error', kicad: 'power_pin_not_driven' },
  clash: { name: 'Pins that clash', severity: 'error', kicad: 'pin_to_pin' },
  'not-connected-used': { name: 'Unused pin with a connection', severity: 'warning', kicad: 'no_connect_connected' },
  'unused-alone': { name: 'Unused mark without a pin', severity: 'warning', kicad: 'no_connect_dangling' },
  'loose-wire': { name: 'Wire without a pin', severity: 'error', kicad: 'wire_dangling' },
  'open-end': { name: 'Open end of a wire', severity: 'warning', kicad: 'unconnected_wire_endpoint' },
  'loose-label': { name: 'Label without a pin', severity: 'error', kicad: 'label_dangling' },
  'lonely-label': { name: 'Label with one pin', severity: 'warning', kicad: 'isolated_pin_label' },
  'label-on-crossing': { name: 'Label where wires cross', severity: 'warning', kicad: 'label_multiple_wires' },
  'two-names': { name: 'Wire with two names', severity: 'warning', kicad: 'multiple_net_names' },
  'alike-names': { name: 'Names that look alike', severity: 'warning', kicad: 'similar_labels' },
  'same-name-apart': { name: 'Same name, not connected', severity: 'warning', kicad: 'same_local_global_label' },
  'block-pins': { name: "Block that doesn't match its sheet", severity: 'error', kicad: 'hier_label_mismatch' },
  'same-ref': { name: 'Two parts with one label', severity: 'error', kicad: 'duplicate_reference' },
  'no-ref': { name: 'Part without a number', severity: 'error', kicad: 'unannotated' },
  'missing-unit': { name: "Part that isn't complete", severity: 'warning', kicad: 'missing_unit' },
  'off-grid': { name: 'Off the grid', severity: 'warning', kicad: 'endpoint_off_grid' }
} as const satisfies Record<string, { name: string; severity: Severity; kicad: string }>

export type CheckRule = keyof typeof CHECK_RULES
export const RULE_IDS = Object.keys(CHECK_RULES) as [CheckRule, ...CheckRule[]]

const LETTER = { input: 'i', output: 'o', bidirectional: 'b', 'tri-state': 't', passive: 'p', free: 'f', unspecified: 'u', 'power-in': 'w', 'power-out': 'W', 'open-collector': 'c', 'open-emitter': 'e', 'not-connected': 'n' } as const satisfies Record<PinKind, string>

/** Kinds of pins that must not share a wire. They are the defaults of KiCad, found by trying every pair in it. */
const ERRORS = 'oo oW oc oe tW WW Wc We'.split(' ')
const WARNINGS = 'ot tw tc te bW be'.split(' ')

export function clashOf(a: PinKind, b: PinKind): Severity | null {
  const [x, y] = [LETTER[a], LETTER[b]]
  const has = (list: string[]): boolean => list.includes(x + y) || list.includes(y + x)
  // What an unspecified pin does isn't known, so it can't be said to fit
  if ((x === 'u' || y === 'u') && x !== 'f' && y !== 'f') return 'warning'
  return has(ERRORS) ? 'error' : has(WARNINGS) ? 'warning' : null
}

/** What can give an input its signal. */
export const GIVES_SIGNAL: ReadonlySet<PinKind> = new Set(['output', 'bidirectional', 'tri-state', 'passive', 'power-out'])
