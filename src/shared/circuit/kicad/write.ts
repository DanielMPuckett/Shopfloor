import type { PartPin, PartValue } from '../../item-types'
import { MAIN, pinsOf, refAt, sheetUses, symbolOf, unitAt, type CircuitDesign, type NetLabel, type PartText, type PlacedPart, type Sheet } from '../design'
import { drawPart, partTexts, type Mark } from '../draw'
import { circuitItem } from '../nets'
import { CHECK_RULES } from '../rules'
import { tidy, turnedBack, type Drawing, type PartSymbol, type Point, type SymbolPin } from '../symbol'

// ---------------------------------------------------------------------------
// Writes a KiCad project: a .kicad_pro file and a .kicad_sch file for each
// sheet. The same design always gives the same text.
// ---------------------------------------------------------------------------

/** What KiCad 9 writes, which newer ones read as well. */
const FORMAT = 20250114
/** Supplies for only one sheet came with KiCad 10. */
const FORMAT_10 = 20260306

/** A text goes between quotes, a word doesn't. */
class Text {
  constructor(readonly text: string) {}
}
type Out = string | number | Text | Out[]
const q = (text: string): Text => new Text(text)
const yes = (name: string, on: boolean): Out[] => [name, on ? 'yes' : 'no']

const quoted = (text: string): string => `"${text.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`

/** As KiCad does: a list with only words is on one line, and others have a line for each list in them. */
function sxText(value: Out, depth = 0): string {
  if (value instanceof Text) return quoted(value.text)
  if (!Array.isArray(value)) return String(value)
  const inner = value.map((item) => sxText(item, depth + 1))
  if (!value.some(Array.isArray) || value[0] === 'pts') return `(${inner.join(' ')})`
  const space = '\t'.repeat(depth + 1)
  return `(${inner.map((text, i) => (Array.isArray(value[i]) ? `\n${space}${text}` : i === 0 ? text : ` ${text}`)).join('')}\n${'\t'.repeat(depth)})`
}
const fileText = (value: Out): string => `${sxText(value)}\n`

/** The same words always give the same id. */
export function uuidOf(...words: string[]): string {
  const text = words.join('\n')
  const digits = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x5bd1e995].map((start) => {
    let hash = start
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) ^ (hash >>> 15)
    return (hash >>> 0).toString(16).padStart(8, '0')
  }).join('')
  return `${digits.slice(0, 8)}-${digits.slice(8, 12)}-5${digits.slice(13, 16)}-a${digits.slice(17, 20)}-${digits.slice(20)}`
}

const swapped = <T extends string>(names: Record<string, T | undefined>): Record<string, string> => Object.fromEntries(Object.entries(names).map(([theirs, ours]) => [ours, theirs]))
const PIN_KIND: Record<PartPin['kind'], string> = {
  input: 'input', output: 'output', bidirectional: 'bidirectional', 'tri-state': 'tri_state', passive: 'passive', free: 'free', unspecified: 'unspecified',
  'power-in': 'power_in', 'power-out': 'power_out', 'open-collector': 'open_collector', 'open-emitter': 'open_emitter', 'not-connected': 'no_connect'
}
const MARK: Record<NonNullable<SymbolPin['mark']>, string> = { inverted: 'inverted', clock: 'clock', 'inverted-clock': 'inverted_clock', low: 'input_low' }
const TOWARDS: Record<SymbolPin['towards'], number> = { right: 0, up: 90, left: 180, down: 270 }
const SIGNAL = { ...swapped<NonNullable<NetLabel['signal']>>({ input: 'input', output: 'output', bidirectional: 'both', passive: 'passive' }) }

/** In the name of a wire, "/" stands between sheets. */
const netName = (name: string): string => name.replaceAll('/', '{slash}')
const libraryName = (name: string): string => name.replace(/[{}/:"<>\\|\n\t]/g, (c) => ({ '{': '{brace}', '/': '{slash}', ':': '{colon}', '"': '{dblquote}', '<': '{lt}', '>': '{gt}', '\\': '{backslash}', '|': '{bar}', '\n': '{return}', '\t': '{tab}' })[c] ?? c)

const at = ([x, y]: Point, angle?: number): Out[] => ['at', x, y, ...(angle != null ? [angle] : [])]
/** In a symbol, KiCad's y goes up. */
const up = ([x, y]: Point): Point => [x, tidy(-y)]
const xy = (p: Point): Out[] => ['xy', ...p]

const font = (size = 1.27): Out[] => ['font', ['size', size, size]]
const effects = (size?: number, justify: readonly string[] = [], isHidden = false): Out[] => ['effects', font(size), ...(justify.length > 0 ? [['justify', ...justify]] : []), ...(isHidden ? [yes('hide', true)] : [])]

/** A line, box and so on. `usual` is the width of a line whose width the design doesn't say. */
function shape(item: Exclude<Drawing, { kind: 'text' }>, usual: number, to: (p: Point) => Point = (p) => p): Out[] {
  const look: Out[] = [
    ['stroke', ['width', item.width ?? usual], ['type', 'default']],
    ['fill', ['type', item.fill === 'line' ? 'outline' : item.fill === 'paper' ? 'background' : 'none']]
  ]
  switch (item.kind) {
    case 'line': return ['polyline', ['pts', ...item.points.map(to).map(xy)], ...look]
    case 'curve': return ['bezier', ['pts', ...item.points.map(to).map(xy)], ...look]
    case 'box': return ['rectangle', ['start', ...to(item.from)], ['end', ...to(item.to)], ...look]
    case 'circle': return ['circle', ['center', ...to(item.at)], ['radius', item.radius], ...look]
    case 'arc': return ['arc', ['start', ...to(item.from)], ['mid', ...to(item.through)], ['end', ...to(item.to)], ...look]
  }
}

/** A part can also have a footprint that Shopfloor drew, which has no name in KiCad. */
const footprintOf = (value: PartValue): string => (typeof value.footprint === 'string' ? value.footprint : '')

const field = (name: string, text: string, place: Out[], look: Out[] = effects(undefined, [], true)): Out[] => ['property', q(name), q(text), place, look]

/** One symbol, as a library or a sheet has it. Only a library puts no other name in front. */
function symbolText(fullName: string, value: PartValue): Out[] {
  const name = fullName.slice(fullName.indexOf(':') + 1)
  const symbol: PartSymbol = symbolOf(value)
  const all = [...symbol.pins, ...symbol.shapes]
  const [hasUnits, hasStyles] = [all.some((piece) => piece.unit != null), all.some((piece) => piece.style != null)]
  const parts = new Map<string, Out[]>()
  const byNumber = new Map(value.pins.map((p) => [p.number, p]))
  const put = (piece: { unit?: number; style?: number }, usual: number, item: Out[]): void => {
    // 0 stands for all of them
    const key = `${piece.unit ?? (hasUnits ? 0 : usual)}_${piece.style ?? (hasStyles ? 0 : 1)}`
    parts.set(key, [...(parts.get(key) ?? []), item])
  }
  for (const item of symbol.shapes) {
    if (item.kind !== 'text') put(item, 0, shape(item, 0.254, up))
    // Here it is in tenths of a degree
    else put(item, 0, ['text', q(item.text), at(up(item.at), item.turn != null ? 900 : 0), effects(item.size, item.align != null ? [item.align] : [])])
  }
  for (const drawn of symbol.pins) {
    const pin = byNumber.get(drawn.pin)
    if (pin == null) continue
    const look = drawn.mark != null ? MARK[drawn.mark] : 'line'
    put(drawn, 1, [
      'pin', PIN_KIND[pin.kind], look, at(up(drawn.at), TOWARDS[drawn.towards]), ['length', drawn.length], ...(drawn.hidden === true ? [yes('hide', true)] : []),
      ['name', q(pin.name), effects()], ['number', q(pin.number), effects()], ...(pin.roles ?? []).map((role) => ['alternate', q(role.name), PIN_KIND[role.kind], look])
    ])
  }
  const { 'KiCad symbol': _, ...fields } = value.fields ?? {}
  const corner = at([0, 0], 0)
  return [
    'symbol', q(fullName),
    ...(value.supply != null ? [value.supply === 'sheet' ? ['power', 'local'] : ['power']] : []),
    ...(symbol.hide?.includes('numbers') === true ? [['pin_numbers', yes('hide', true)]] : []),
    ['pin_names', ['offset', symbol.nameGap ?? 0.508], ...(symbol.hide?.includes('names') === true ? [yes('hide', true)] : [])],
    yes('exclude_from_sim', false), yes('in_bom', true), yes('on_board', true),
    field('Reference', value.supply != null ? '#PWR' : (value.prefix ?? 'U'), corner, value.supply != null ? effects(undefined, [], true) : effects()),
    field('Value', value.value ?? name, corner, effects()),
    field('Footprint', footprintOf(value), corner),
    ...Object.entries({ Datasheet: '', Description: '', ...fields }).map(([key, text]) => field(key, text, corner)),
    ...[...parts].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([key, items]) => ['symbol', q(`${name}_${key}`), ...items]),
    yes('embedded_fonts', false)
  ]
}

const AHEAD = { start: 1, middle: 0, end: -1 } as const
const ASIDE = { on: -1, middle: 0, under: 1 } as const

/** A label or value beside its part. KiCad turns the box of the text with the part, so here it is turned back. */
function placedField(name: string, text: string, part: PlacedPart, own: PartText | undefined, auto: Extract<Mark, { kind: 'text' }> | undefined, hide: boolean): Out[] {
  const isUpright = own != null ? own.turn != null : auto?.turn != null
  const angle = ((isUpright ? 90 : 0) + (part.turn ?? 0)) % 180
  const ahead = own != null ? { left: 1, right: -1, middle: 0 }[own.align ?? 'middle'] : AHEAD[auto?.align ?? 'middle']
  const aside = own != null ? 0 : ASIDE[auto?.sits ?? 'middle']
  const [x, y] = turnedBack(isUpright ? [aside, -ahead] : [ahead, aside], part)
  const [along, across] = angle === 0 ? [x, y] : [-y, x]
  const justify = [...(along !== 0 ? [along > 0 ? 'left' : 'right'] : []), ...(across !== 0 ? [across < 0 ? 'bottom' : 'top'] : [])]
  return field(name, text, at(own?.at ?? auto?.at ?? part.at, angle), effects(undefined, justify, hide || own?.hide === true))
}

export interface KicadProject {
  /** The texts of the files, by their names. */
  files: Record<string, string>
  /** The sheet to open. */
  main: string
}

/** The project that KiCad opens. `name` is what its files are called. */
export function writeKicad(design: CircuitDesign, name: string): KicadProject {
  const uses = sheetUses(design)
  const rootId = uuidOf(name, MAIN)
  const files = new Map([[MAIN, name]])
  for (const [id, sheet] of Object.entries(design.sheets)) {
    if (id === MAIN) continue
    const base = sheet.name.replace(/[^\p{L}\p{N} _.-]+/gu, '-').trim().replace(/^\.+|\.+$/g, '') || id
    // Windows and macOS don't tell "Power" from "power"
    const isTaken = (file: string): boolean => [...files.values()].some((f) => f.toLowerCase() === file.toLowerCase())
    let file = base
    for (let n = 2; isTaken(file); n++) file = `${base}-${n}`
    files.set(id, file)
  }
  const fileOf = (id: string): string => `${files.get(id) ?? id}.kicad_sch`
  const blockId = (sheetId: string, id: string): string => uuidOf(name, sheetId, 'block', id)

  /** The way to each use of a sheet, in KiCad's ids. */
  const ways = new Map(uses.map((use) => {
    let sheetId = MAIN
    const steps = [rootId]
    for (const id of use.path === '' ? [] : use.path.split('/')) {
      steps.push(blockId(sheetId, id))
      sheetId = design.sheets[sheetId].blocks.find((b) => b.id === id)?.sheet ?? sheetId
    }
    return [use.path, `/${steps.join('/')}`]
  }))

  // Two parts can have the same name, but not the same symbol
  const names = new Map<string, { full: string; own?: string }>()
  const taken = new Map<string, number>()
  for (const [id, { name: partName, value }] of Object.entries(design.library.part)) {
    const given = value.fields?.['KiCad symbol']
    const full = given != null && given !== '' ? given : `Shopfloor:${libraryName(partName)}`
    const count = taken.get(full) ?? 0
    taken.set(full, count + 1)
    names.set(id, { full, ...(count > 0 ? { own: `${full.slice(full.indexOf(':') + 1)}_${id.slice(-6)}_${count}` } : {}) })
  }
  const nameOf = (id: string): { full: string; own?: string } => names.get(id) ?? { full: id }

  let supplies = 0
  function partText(sheetId: string, part: PlacedPart): Out[] {
    const { value } = design.library.part[part.part]
    const own = uses.filter((use) => use.sheet === sheetId)
    const isSupply = value.supply != null
    const hidden = isSupply ? own.map(() => `#PWR${String(++supplies).padStart(2, '0')}`) : []
    const refs = own.map((use, i) => ({ way: ways.get(use.path) ?? '', ref: hidden[i] ?? refAt(part, use.path) ?? '', unit: unitAt(part, use.path) }))
    const [first] = refs
    const unit = first?.unit ?? part.unit ?? 1
    const ref = first?.ref ?? part.ref ?? ''
    const { full, own: ownName } = nameOf(part.part)
    const auto = partTexts(value, { ...part, texts: undefined }, isSupply ? undefined : ref, drawPart(value, part, unit)).filter((mark) => mark.kind === 'text')
    const { 'KiCad symbol': _, ...fields } = { ...value.fields, ...part.fields }
    const leaves = (what: NonNullable<PlacedPart['leaveOut']>[number]): boolean => part.leaveOut?.includes(what) === true
    return [
      'symbol', ...(ownName != null ? [['lib_name', q(ownName)]] : []), ['lib_id', q(full)], at(part.at, part.turn ?? 0), ...(part.mirror != null ? [['mirror', part.mirror]] : []),
      ['unit', unit], ...(part.style != null ? [['convert', part.style]] : []),
      yes('exclude_from_sim', leaves('simulation')), yes('in_bom', !leaves('parts-list')), yes('on_board', !leaves('board')), yes('dnp', leaves('fitting')),
      ['uuid', q(uuidOf(name, sheetId, 'part', part.id))],
      placedField('Reference', ref, part, part.texts?.ref, auto.find((mark) => mark.role === 'ref'), isSupply),
      placedField('Value', part.value ?? value.value ?? '', part, part.texts?.value, auto.find((mark) => mark.role === 'value'), false),
      field('Footprint', part.footprint ?? footprintOf(value), at(part.at, 0)),
      ...Object.entries({ Datasheet: '', Description: '', ...fields }).map(([key, text]) => field(key, text, at(part.at, 0))),
      ...value.pins.map((pin) => ['pin', q(pin.number), ['uuid', q(uuidOf(name, sheetId, 'pin', part.id, pin.number))], ...(part.roles?.[pin.number] != null ? [['alternate', q(part.roles[pin.number])]] : [])]),
      ['instances', ['project', q(name), ...refs.map((use) => ['path', q(use.way), ['reference', q(use.ref)], ['unit', use.unit]])]]
    ]
  }

  function sheetText(sheetId: string, sheet: Sheet): string {
    const id = (kind: string, i: number): Out[] => ['uuid', q(uuidOf(name, sheetId, kind, String(i)))]
    const plainLine: Out[] = ['stroke', ['width', 0], ['type', 'default']]
    const lines = (kind: 'wire' | 'bus', all: Sheet['wires']): Out[][] =>
      // In KiCad every wire is straight
      all.flatMap((line) => line.slice(1).map((end, i) => [line[i], end])).filter(([a, b]) => a[0] !== b[0] || a[1] !== b[1]).map(([a, b], i) => [kind, ['pts', xy(a), xy(b)], plainLine, id(kind, i)])
    const used = [...new Set(sheet.parts.map((p) => p.part))].sort()
    const label = ({ reach, name: text, at: place, turn, signal }: NetLabel, i: number): Out[] => {
      const justify = turn === 180 || turn === 270 ? 'right' : 'left'
      const kind = { sheet: 'label', everywhere: 'global_label', block: 'hierarchical_label' }[reach]
      return [kind, q(netName(text)), ...(reach === 'sheet' ? [] : [['shape', SIGNAL[signal ?? 'passive']]]), at(place, turn ?? 0), effects(undefined, reach === 'sheet' ? [justify, 'bottom'] : [justify]), id('label', i)]
    }
    const paper: Out[] = sheet.paper == null ? ['paper', q('A4')] : typeof sheet.paper === 'string' ? ['paper', q(sheet.paper.replace(/ upright$/, '')), ...(sheet.paper.endsWith(' upright') ? ['portrait'] : [])] : ['paper', q('User'), ...sheet.paper]
    const title = Object.entries(sheet.title ?? {}).map(([key, text]): Out[] => {
      const comment = /^comment (\d)$/.exec(key)?.[1]
      return comment != null ? ['comment', comment, q(text)] : [key, q(text)]
    }).filter(([key]) => ['title', 'date', 'rev', 'company', 'comment'].includes(key as string))
    const needs10 = Object.values(design.library.part).some(({ value }) => value.supply === 'sheet')
    return fileText([
      'kicad_sch', ['version', needs10 ? FORMAT_10 : FORMAT], ['generator', q('shopfloor')], ['uuid', q(sheetId === MAIN ? rootId : uuidOf(name, sheetId))],
      paper, ...(title.length > 0 ? [['title_block', ...title]] : []),
      ['lib_symbols', ...used.map((part) => symbolText(nameOf(part).own ?? nameOf(part).full, design.library.part[part].value))],
      ...(sheetId === MAIN ? Object.entries(design.busGroups).map(([key, members]) => ['bus_alias', q(key), ['members', ...members.map((m) => q(netName(m)))]]) : []),
      ...sheet.drawings.map((item, i) => (item.kind === 'text' ? ['text', q(item.text), yes('exclude_from_sim', false), at(item.at, item.turn ?? 0), effects(item.size, item.align != null ? [item.align] : []), id('drawn-text', i)] : [...shape(item, 0), id('drawing', i)])),
      ...sheet.notes.map((note, i) => [
        note.box != null ? 'text_box' : 'text', q(note.text), yes('exclude_from_sim', false), at(note.at, note.turn ?? 0),
        ...(note.box != null ? [['size', ...note.box], plainLine, ['fill', ['type', 'none']]] : []), effects(note.size, note.align != null ? [note.align] : []), id('note', i)
      ]),
      ...sheet.dots.map((dot, i) => ['junction', at(dot), ['diameter', 0], ['color', 0, 0, 0, 0], id('dot', i)]),
      ...sheet.unused.map((place, i) => ['no_connect', at(place), id('unused', i)]),
      ...sheet.taps.map(([[x, y], [x2, y2]], i) => ['bus_entry', at([x, y]), ['size', tidy(x2 - x), tidy(y2 - y)], plainLine, id('tap', i)]),
      ...lines('wire', sheet.wires), ...lines('bus', sheet.buses),
      ...sheet.labels.map(label),
      ...sheet.parts.map((part) => partText(sheetId, part)),
      ...sheet.blocks.map((block) => {
        const [x, y] = block.at
        const [w, h] = block.size
        const paths = uses.filter((use) => use.sheet === sheetId).map((use) => ['path', q(ways.get(use.path) ?? ''), ['page', q(String(uses.findIndex((u) => u.path === (use.path === '' ? block.id : `${use.path}/${block.id}`)) + 1))]])
        const leaves = (what: 'fitting' | 'parts-list' | 'board' | 'simulation'): boolean => block.leaveOut?.includes(what) === true
        return [
          'sheet', at(block.at), ['size', w, h], yes('exclude_from_sim', leaves('simulation')), yes('in_bom', !leaves('parts-list')), yes('on_board', !leaves('board')), yes('dnp', leaves('fitting')),
          ['stroke', ['width', 0.1524], ['type', 'solid']], ['fill', ['color', 0, 0, 0, '0.0000']], ['uuid', q(blockId(sheetId, block.id))],
          field('Sheetname', block.name, at([x, tidy(y - 0.7)], 0), effects(undefined, ['left', 'bottom'])), field('Sheetfile', fileOf(block.sheet), at([x, tidy(y + h + 0.6)], 0), effects(undefined, ['left', 'top'])),
          ...block.pins.map((pin, i) => {
            const side = pin.at[0] === x ? 180 : pin.at[0] === tidy(x + w) ? 0 : pin.at[1] === y ? 90 : 270
            return ['pin', q(netName(pin.name)), SIGNAL[pin.signal ?? 'passive'], at(pin.at, side), ['uuid', q(uuidOf(name, sheetId, 'block-pin', block.id, String(i)))], effects(undefined, [side === 180 || side === 270 ? 'left' : 'right'])]
          }),
          ['instances', ['project', q(name), ...paths]]
        ]
      }),
      ...(sheetId === MAIN ? [['sheet_instances', ['path', q('/'), ['page', q('1')]]]] : []),
      yes('embedded_fonts', false)
    ])
  }

  const severities = Object.fromEntries(Object.entries(design.check ?? {}).map(([rule, level]) => [CHECK_RULES[rule as keyof typeof CHECK_RULES].kicad, level === 'off' ? 'ignore' : level]))
  const project = {
    ...(Object.keys(severities).length > 0 ? { erc: { rule_severities: severities } } : {}),
    meta: { filename: `${name}.kicad_pro`, version: 3 },
    sheets: Object.entries(design.sheets).flatMap(([id]) => (id === MAIN ? [[rootId, 'Root']] : [])),
    text_variables: {}
  }
  return {
    main: fileOf(MAIN),
    files: {
      [`${name}.kicad_pro`]: `${JSON.stringify(project, null, 2)}\n`,
      ...Object.fromEntries(Object.entries(design.sheets).filter(([id]) => ways.size > 0 && uses.some((use) => use.sheet === id)).map(([id, sheet]) => [fileOf(id), sheetText(id, sheet)]))
    }
  }
}

/** The parts and connections as KiCad's netlist, `*.net`, which board programs read. */
export function writeNetlist(design: CircuitDesign, file: string): string {
  const { parts, nets } = circuitItem(design)
  const pins = new Map<string, PartPin>()
  const details = new Map<string, { part: PlacedPart; value: PartValue; name: string; way: string[] }>()
  for (const use of sheetUses(design)) {
    for (const part of design.sheets[use.sheet].parts) {
      const { value, name } = design.library.part[part.part]
      const ref = refAt(part, use.path)
      if (ref == null || value.supply != null) continue
      if (!details.has(ref)) details.set(ref, { part, value, name, way: use.names })
      for (const { pin } of pinsOf(part, value, unitAt(part, use.path))) pins.set(`${ref} ${pin.number}`, pin)
    }
  }
  return fileText([
    'export', ['version', q('E')],
    ['design', ['source', q(file)], ['tool', q('Shopfloor')]],
    ['components', ...parts.filter((p) => p.leaveOut?.includes('board') !== true).map((p) => {
      const known = details.get(p.ref)
      const { 'KiCad symbol': full = `Shopfloor:${libraryName(known?.name ?? p.ref)}`, ...fields } = { ...known?.value.fields, ...known?.part.fields }
      const colon = full.indexOf(':')
      return [
        'comp', ['ref', q(p.ref)], ['value', q(p.value ?? '')], ...(p.footprint != null ? [['footprint', q(p.footprint)]] : []),
        ...(Object.keys(fields).length > 0 ? [['fields', ...Object.entries(fields).map(([key, text]) => ['field', ['name', q(key)], q(text)])]] : []),
        ['libsource', ['lib', q(colon > 0 ? full.slice(0, colon) : '')], ['part', q(full.slice(colon + 1))], ['description', q(fields['Description'] ?? '')]],
        ...(['fitting', 'parts-list'] as const).filter((what) => p.leaveOut?.includes(what)).map((what) => ['property', ['name', q(what === 'fitting' ? 'dnp' : 'exclude_from_bom')]]),
        ['sheetpath', ['names', q(`/${(known?.way ?? []).map((n) => `${netName(n)}/`).join('')}`)], ['tstamps', q('/')]]
      ]
    })],
    ['nets', ...nets.map((net, i) => ['net', ['code', q(String(i + 1))], ['name', q(net.name)], ...net.pins.filter((p) => !parts.some((part) => part.ref === p.ref && part.leaveOut?.includes('board') === true)).map((p) => {
      const pin = pins.get(`${p.ref} ${p.pin}`)
      return ['node', ['ref', q(p.ref)], ['pin', q(p.pin)], ...(pin != null && pin.name !== '' ? [['pinfunction', q(pin.name)]] : []), ['pintype', q(pin != null ? PIN_KIND[pin.kind] : 'passive')]]
    })])]
  ])
}
