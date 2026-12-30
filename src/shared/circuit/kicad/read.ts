import type { PartPin, PartValue } from '../../item-types'
import { MAIN, designText, emptySheet, readDesign, type CircuitDesign, type KeptPart, type NetLabel, type PartText, type PlacedPart, type Sheet } from '../design'
import { CHECK_RULES, RULE_IDS } from '../rules'
import { tidy, turned, type Drawing, type PartSymbol, type Point, type SymbolPin } from '../symbol'
import { all, isNamed, isSet, one, readSx, word, type Named, type Sx } from './sexpr'

// ---------------------------------------------------------------------------
// Reads a KiCad project: the .kicad_sch files of version 6 and newer.
// What Shopfloor has no place for is listed for the person, never left out in
// silence.
// ---------------------------------------------------------------------------

export interface LeftOut {
  what: string
  count: number
  /** The names of the sheets. */
  sheets: string[]
}

export interface KicadImport {
  design: CircuitDesign
  leftOut: LeftOut[]
}

/** The newest version of the format that this was tried with, from KiCad 10. */
const NEWEST = 20260306

const PIN_KIND: Record<string, PartPin['kind']> = {
  input: 'input', output: 'output', bidirectional: 'bidirectional', tri_state: 'tri-state', passive: 'passive', free: 'free', unspecified: 'unspecified',
  power_in: 'power-in', power_out: 'power-out', open_collector: 'open-collector', open_emitter: 'open-emitter', no_connect: 'not-connected', unconnected: 'not-connected'
}
const MARK: Record<string, SymbolPin['mark']> = { inverted: 'inverted', clock: 'clock', inverted_clock: 'inverted-clock', input_low: 'low', output_low: 'low', clock_low: 'inverted-clock', edge_clock_high: 'inverted-clock' }
const TOWARDS: Record<string, SymbolPin['towards']> = { 0: 'right', 90: 'up', 180: 'left', 270: 'down' }
const SIGNAL: Record<string, NetLabel['signal']> = { input: 'input', output: 'output', bidirectional: 'both', tri_state: 'both', passive: 'passive' }

/** Things that have no place in Shopfloor's file, in plain words. */
const NAMES: Record<string, string> = {
  image: 'Pictures', table: 'Tables', netclass_flag: 'Net class labels', directive_label: 'Net class labels', rule_area: 'Rule areas', group: 'Groups',
  embedded_files: 'Embedded files', net_chain: 'Net chains', symbol_instances: 'Old lists of labels'
}
/** Says nothing about the circuit, or is worked out again. */
const SILENT = new Set(['version', 'generator', 'generator_version', 'uuid', 'paper', 'title_block', 'lib_symbols', 'sheet_instances', 'embedded_fonts'])

const ESCAPED: Record<string, string> = { slash: '/', backslash: '\\', space: ' ', tab: '\t', return: '\n', brace: '{', lt: '<', gt: '>', colon: ':', dblquote: '"', quote: "'", bar: '|', amp: '&', tilde: '~' }
const plain = (name: string): string => name.replace(/\{(\w+)\}/g, (whole, code: string) => ESCAPED[code] ?? whole)

const number = (value: Sx | undefined): number => tidy(Number(value ?? 0))
const position = (list: Sx[] | undefined): Point => [number(list?.[1]), number(list?.[2])]
/** In a symbol, KiCad's y goes up. */
const flipped = (list: Sx[] | undefined): Point => [number(list?.[1]), tidy(-number(list?.[2]))]
const angle = (list: Sx[] | undefined): number => ((Math.round(Number(list?.[3] ?? 0)) % 360) + 360) % 360
const points = (list: Sx[], read = position): Point[] => all(one(list, 'pts') ?? [], 'xy').map(read)

/** A short name for a file, such as the id of a sheet. */
const slug = (text: string): string => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '')

/** The same content gets the same id on every import. */
function mark(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6)
}

/** KiCad 10 writes several pins on one place as [1,3,5-8]. */
function pinNumbers(written: string): string[] {
  const list = /^\[(.+)\]$/.exec(written)?.[1]
  if (list == null) return [written]
  return list.split(',').flatMap((piece) => {
    const range = /^\s*([A-Za-z]*)(\d+)\s*-\s*\1(\d+)\s*$/.exec(piece)
    if (range == null) return [piece.trim()]
    const [first, last] = [Number(range[2]), Number(range[3])]
    return last < first || last - first > 1000 ? [piece.trim()] : Array.from({ length: last - first + 1 }, (_, i) => `${range[1]}${first + i}`)
  }).filter(Boolean)
}

// ---------------------------------------------------------------------------
// Symbols
// ---------------------------------------------------------------------------

function look(item: Sx[]): { width?: number; fill?: 'line' | 'paper' } {
  const width = number(one(one(item, 'stroke') ?? [], 'width')?.[1])
  const fill = word(one(item, 'fill') ?? [], 'type')
  return { ...(width > 0 && width !== 0.254 ? { width } : {}), ...(fill === 'outline' ? { fill: 'line' as const } : fill != null && fill !== 'none' ? { fill: 'paper' as const } : {}) }
}

/** A line, box and so on, in a symbol or on a sheet. Null for anything else. */
function shape(item: Named, at: (list: Sx[] | undefined) => Point): Drawing | null {
  const [kind] = item
  if (kind === 'polyline') {
    const corners = points(item, at)
    return corners.length > 1 ? { kind: 'line', points: corners, ...look(item) } : null
  }
  if (kind === 'bezier') {
    const [a, b, c, d] = points(item, at)
    return d != null ? { kind: 'curve', points: [a, b, c, d], ...look(item) } : null
  }
  if (kind === 'rectangle') return { kind: 'box', from: at(one(item, 'start')), to: at(one(item, 'end')), ...look(item) }
  if (kind === 'circle') {
    const radius = number(word(item, 'radius'))
    return radius > 0 ? { kind: 'circle', at: at(one(item, 'center')), radius, ...look(item) } : null
  }
  if (kind === 'arc' && one(item, 'mid') != null) return { kind: 'arc', from: at(one(item, 'start')), through: at(one(item, 'mid')), to: at(one(item, 'end')), ...look(item) }
  return null
}

const effectsOf = (item: Sx[]): Sx[] => one(item, 'effects') ?? []
const isHidden = (item: Sx[]): boolean => isSet(item, 'hide') || isSet(effectsOf(item), 'hide')
const alignOf = (item: Sx[]): 'left' | 'right' | undefined => (['left', 'right'] as const).find((side) => one(effectsOf(item), 'justify')?.includes(side))
const sizeOf = (item: Sx[]): number | undefined => {
  const size = number(one(one(effectsOf(item), 'font') ?? [], 'size')?.[1])
  return size > 0 && size !== 1.27 ? size : undefined
}

export interface ReadSymbol {
  id: string
  kept: KeptPart
  /** Kinds of things in it that have no place here. */
  leftOut: string[]
}

/** The fields of a part or symbol, by name. */
const properties = (list: Sx[]): Map<string, Named> => new Map(all(list, 'property').filter((p) => typeof p[1] === 'string').map((p) => [p[1] as string, p]))
const textOf = (field: Named | undefined): string => (typeof field?.[2] === 'string' ? (field[2] === '~' ? '' : field[2]) : '')
const ORDINARY = new Set(['Reference', 'Value', 'Footprint'])

/** Reads one symbol, from a library or from the copy in a sheet. */
export function readSymbol(symbol: Named): ReadSymbol {
  const fullName = String(symbol[1])
  const name = plain(fullName.slice(fullName.indexOf(':') + 1))
  const fields = properties(symbol)
  const leftOut: string[] = []
  const pins = new Map<string, PartPin>()
  const drawn: PartSymbol = { pins: [], shapes: [] }
  for (const part of [symbol, ...all(symbol, 'symbol')]) {
    // "Name_2_1" is unit 2 in the first style, and 0 stands for all of them
    const [, unit, style] = part === symbol ? [] : (/_(\d+)_(\d+)$/.exec(String(part[1])) ?? [])
    const only = { ...(Number(unit) > 0 ? { unit: Number(unit) } : {}), ...(Number(style) > 0 ? { style: Number(style) } : {}) }
    for (const item of part.slice(part === symbol ? 2 : 1)) {
      if (!isNamed(item)) continue
      if (item[0] === 'pin') {
        const at = one(item, 'at')
        const pinName = String(one(item, 'name')?.[1] ?? '')
        const kind = PIN_KIND[String(item[1])] ?? 'unspecified'
        const roles = all(item, 'alternate').map((a) => ({ name: String(a[1]), kind: PIN_KIND[String(a[2])] ?? ('unspecified' as const) }))
        for (const given of pinNumbers(String(one(item, 'number')?.[1] ?? ''))) {
          // A pin needs a number, also in an old symbol without one
          const written = given !== '' ? given : `no${pins.size + 1}`
          if (!pins.has(written)) pins.set(written, { number: written, name: pinName === '~' ? '' : plain(pinName), kind, ...(roles.length > 0 ? { roles } : {}) })
          const shapeMark = MARK[String(item[2])]
          drawn.pins.push({
            pin: written, at: flipped(at), towards: TOWARDS[angle(at)] ?? 'right', length: number(word(item, 'length')),
            ...(shapeMark != null ? { mark: shapeMark } : {}), ...(isHidden(item) ? { hidden: true as const } : {}), ...only
          })
        }
      } else if (item[0] === 'text' || item[0] === 'text_box') {
        const size = sizeOf(item)
        // Written in tenths of a degree here, and in degrees everywhere else
        const upright = angle(one(item, 'at')) % 180 === 0
        const align = alignOf(item)
        drawn.shapes.push({ kind: 'text', at: flipped(one(item, 'at')), text: plain(String(item[1])), ...(size != null ? { size } : {}), ...(upright ? {} : { turn: 90 as const }), ...(align != null ? { align } : {}), ...only })
      } else {
        const found = shape(item, flipped)
        if (found != null) drawn.shapes.push({ ...found, ...only })
        else if (['polyline', 'bezier', 'circle', 'arc', 'image'].includes(item[0])) leftOut.push('Shapes in symbols')
      }
    }
  }

  // "Single style" is what the first style is when there is no second one
  if (![...drawn.pins, ...drawn.shapes].some((piece) => (piece.style ?? 1) > 1)) for (const piece of [...drawn.pins, ...drawn.shapes]) delete piece.style
  if (![...drawn.pins, ...drawn.shapes].some((piece) => (piece.unit ?? 1) > 1)) for (const piece of [...drawn.pins, ...drawn.shapes]) delete piece.unit

  const hides = (list: string): boolean => {
    const setting = one(symbol, list)
    return setting != null && isSet(setting, 'hide')
  }
  const hide = [...(hides('pin_numbers') ? (['numbers'] as const) : []), ...(hides('pin_names') ? (['names'] as const) : [])]
  const gap = word(one(symbol, 'pin_names') ?? [], 'offset')
  const power = one(symbol, 'power')
  const value = textOf(fields.get('Value'))
  const prefix = textOf(fields.get('Reference')).replace(/[^A-Za-z]/g, '')
  const footprint = textOf(fields.get('Footprint'))
  const more = Object.fromEntries([['KiCad symbol', fullName] as const, ...[...fields].filter(([key]) => !ORDINARY.has(key)).map(([key, field]) => [key, textOf(field)] as const)].filter(([, text]) => text !== ''))
  const partValue: PartValue = {
    ...(value !== '' ? { value: plain(value) } : {}),
    ...(/^[A-Za-z]{1,4}$/.test(prefix) && power == null ? { prefix } : {}),
    pins: [...pins.values()],
    ...(power != null ? { supply: power[1] === 'local' ? ('sheet' as const) : ('everywhere' as const) } : {}),
    ...(footprint !== '' ? { footprint } : {}),
    symbol: { ...drawn, ...(hide.length > 0 ? { hide } : {}), ...(gap != null && number(gap) !== 0.508 ? { nameGap: Math.abs(number(gap)) } : {}) },
    fields: more
  }
  return { id: `${slug(name) || 'part'}-${mark(JSON.stringify([fullName, partValue]))}`, kept: { name: name || 'Part', version: 1, value: partValue }, leftOut }
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

interface SheetFile {
  id: string
  sheet: Sheet
  /** Parts with the labels KiCad gave them, by the path of KiCad's ids. */
  labelled: Array<{ part: PlacedPart; at: Map<string, { ref: string; unit: number }> }>
  blocks: Array<{ block: Sheet['blocks'][number]; uuid: string; file: string }>
  uuid: string
  version: number
}

/** The text of a file next to the main one, by its path. Null when it isn't there. */
export type ReadFile = (path: string) => string | null

const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/') + 1)

/** Without "." and "..", so that one file always has one name. */
function joined(folder: string, file: string): string {
  const path: string[] = []
  for (const piece of `${folder}${file.replaceAll('\\', '/')}`.split('/')) {
    if (piece === '..' && path.length > 0 && path.at(-1) !== '..') path.pop()
    else if (piece !== '.' && piece !== '') path.push(piece)
  }
  return path.join('/')
}

/** Reads the project whose main sheet is `file`, a path as `read` takes it. */
export function readKicad(file: string, read: ReadFile): KicadImport {
  if (/\.sch$/i.test(file)) throw new Error('This file is from KiCad 5 or older. Open it in a newer KiCad and save it, then import it again.')
  const projectName = file.slice(folderOf(file).length).replace(/\.kicad_sch$/i, '')
  const settings = projectSettings(read(file.replace(/\.kicad_sch$/i, '.kicad_pro')))
  const design: CircuitDesign = { format: 1, name: settings.name || projectName || 'Circuit', library: { part: {} }, busGroups: settings.busGroups, ...(Object.keys(settings.check).length > 0 ? { check: settings.check } : {}), sheets: {} }
  const left = new Map<string, { count: number; sheets: Set<string> }>()
  const files = new Map<string, SheetFile>()

  const resolve = (text: string): string => plain(text.replace(/\$\{([^}]+)\}/g, (whole, key: string) => settings.variables[key] ?? whole))

  function open(path: string, above: string[]): SheetFile {
    const known = files.get(path)
    if (known != null) return known
    const text = read(path)
    if (text == null) throw new Error(`The sheet ${path} is missing.`)
    let content: Named
    try {
      content = readSx(text)
    } catch (err) {
      throw new Error(`${path}: ${err instanceof Error ? err.message : String(err)}`)
    }
    if (content[0] !== 'kicad_sch') throw new Error(`${path} is not a KiCad schematic.`)
    const sheetName = above.length === 0 ? 'Main' : path.slice(folderOf(path).length).replace(/\.kicad_sch$/i, '')
    const base = above.length === 0 ? MAIN : slug(sheetName) || 'sheet'
    const taken = new Set([MAIN, ...[...files.values()].map((f) => f.id)])
    let id = base
    if (above.length > 0) for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
    const result = readSheet(content, id, sheetName, design, { resolve, projectName, leave: (what, count = 1) => {
      const entry = left.get(what) ?? { count: 0, sheets: new Set() }
      entry.count += count
      entry.sheets.add(sheetName)
      left.set(what, entry)
    } })
    files.set(path, result)
    design.sheets[id] = result.sheet
    for (const { block, file: inner } of result.blocks) {
      const next = [joined(folderOf(path), inner), joined(folderOf(file), inner)].find((p) => read(p) != null) ?? joined(folderOf(path), inner)
      if ([...above, path].includes(next)) throw new Error(`The sheet ${next} contains itself.`)
      block.sheet = open(next, [...above, path]).id
    }
    return result
  }
  const main = open(file, [])

  // Which label each part has depends on the blocks that lead to it
  const byId = new Map([...files.values()].map((f) => [f.id, f]))
  const uses = [{ sheet: main, path: '', kicad: `/${main.uuid}` }]
  const count = new Map<SheetFile, number>()
  for (const use of uses) {
    count.set(use.sheet, (count.get(use.sheet) ?? 0) + 1)
    for (const { block, uuid } of use.sheet.blocks) {
      const sheet = byId.get(block.sheet)
      if (sheet != null) uses.push({ sheet, path: use.path === '' ? block.id : `${use.path}/${block.id}`, kicad: `${use.kicad}/${uuid}` })
    }
  }
  for (const { sheet, path, kicad } of uses) {
    for (const { part, at } of sheet.labelled) {
      const label = at.get(kicad)
      if (label == null) continue
      if (count.get(sheet) === 1) {
        part.ref = label.ref
        if (label.unit > 1) part.unit = label.unit
        else delete part.unit
      } else {
        part.uses = { ...part.uses, [path]: { ref: label.ref, ...(label.unit !== (part.unit ?? 1) ? { unit: label.unit } : {}) } }
      }
    }
  }

  const leftOut = [...left].map(([what, { count: n, sheets }]) => ({ what, count: n, sheets: [...sheets] }))
  if (main.version > NEWEST) leftOut.unshift({ what: 'This file is from a newer KiCad than Shopfloor knows. Compare the drawing with the original.', count: 1, sheets: [] })
  // Also checks the result against the format
  return { design: readDesign(designText(design)), leftOut }
}

interface Settings {
  name: string
  variables: Record<string, string>
  busGroups: Record<string, string[]>
  check: NonNullable<CircuitDesign['check']>
}

function projectSettings(text: string | null): Settings {
  const settings: Settings = { name: '', variables: {}, busGroups: {}, check: {} }
  if (text == null) return settings
  let project: { text_variables?: Record<string, unknown>; schematic?: { bus_aliases?: unknown }; erc?: { rule_severities?: Record<string, unknown> } }
  try {
    project = JSON.parse(text)
  } catch {
    return settings
  }
  for (const [key, value] of Object.entries(project.text_variables ?? {})) if (typeof value === 'string') settings.variables[key] = value
  for (const [key, members] of Object.entries(project.schematic?.bus_aliases ?? {})) if (Array.isArray(members)) settings.busGroups[key] = members.map(String)
  for (const id of RULE_IDS) {
    const { kicad, severity } = CHECK_RULES[id]
    const theirs = project.erc?.rule_severities?.[kicad]
    if (theirs === 'ignore') settings.check[id] = 'off'
    // Which pins clash how much is in a table of its own, so there the usual value says nothing
    else if ((theirs === 'error' || theirs === 'warning') && theirs !== severity && id !== 'clash') settings.check[id] = theirs
  }
  return settings
}

interface Reading {
  resolve: (text: string) => string
  projectName: string
  leave: (what: string, count?: number) => void
}

function readSheet(content: Named, id: string, sheetName: string, design: CircuitDesign, { resolve, projectName, leave }: Reading): SheetFile {
  const sheet = emptySheet(sheetName)
  const result: SheetFile = { id, sheet, labelled: [], blocks: [], uuid: word(content, 'uuid') ?? '', version: Number(word(content, 'version')) }

  const paper = one(content, 'paper')
  if (paper?.[1] === 'User') sheet.paper = [number(paper[2]), number(paper[3])]
  else if (typeof paper?.[1] === 'string') sheet.paper = `${paper[1]}${paper.includes('portrait') ? ' upright' : ''}`
  const title = ((one(content, 'title_block') ?? []) as Sx[]).filter(isNamed).map((item): [string, string] => (item[0] === 'comment' ? [`comment ${String(item[1])}`, String(item[2])] : [item[0], String(item[1])]))
  if (title.some(([, text]) => text !== '')) sheet.title = Object.fromEntries(title.filter(([, text]) => text !== '').map(([key, text]) => [key, resolve(text)]))

  const symbols = new Map<string, ReadSymbol>()
  for (const symbol of all(one(content, 'lib_symbols') ?? [], 'symbol')) {
    const found = readSymbol(symbol)
    symbols.set(String(symbol[1]), found)
    design.library.part[found.id] = found.kept
    for (const what of found.leftOut) leave(what)
  }

  const taken = new Set<string>()
  /** Short, and the same on every import. */
  function idFor(uuid: string): string {
    const letters = uuid.replace(/[^A-Za-z0-9]/g, '')
    for (let length = 8; length <= letters.length; length += 4) {
      const short = letters.slice(-length)
      if (taken.has(short)) continue
      taken.add(short)
      return short
    }
    let n = 1
    while (taken.has(`x${n}`)) n++
    taken.add(`x${n}`)
    return `x${n}`
  }

  for (const item of content.slice(1)) {
    if (!isNamed(item) || SILENT.has(item[0])) continue
    const colour = one(one(item, 'stroke') ?? [], 'color')
    if (colour != null && colour.slice(1).some((n) => Number(n) > 0) && !colour.slice(1, 4).every((n) => Number(n) === 0)) leave('Own colours')
    const at = one(item, 'at')
    switch (item[0]) {
      case 'wire':
      case 'bus': {
        const line = points(item)
        if (line.length > 1 && line.some((p) => p[0] !== line[0][0] || p[1] !== line[0][1])) (item[0] === 'wire' ? sheet.wires : sheet.buses).push(line)
        break
      }
      case 'junction':
        sheet.dots.push(position(at))
        break
      case 'no_connect':
        sheet.unused.push(position(at))
        break
      case 'bus_entry': {
        const [x, y] = position(at)
        const [w, h] = position(one(item, 'size'))
        sheet.taps.push([[x, y], [tidy(x + w), tidy(y + h)]])
        break
      }
      case 'label':
      case 'global_label':
      case 'hierarchical_label': {
        const turn = angle(at)
        const signal = item[0] === 'label' ? undefined : SIGNAL[word(item, 'shape') ?? '']
        sheet.labels.push({
          reach: item[0] === 'label' ? 'sheet' : item[0] === 'global_label' ? 'everywhere' : 'block',
          name: resolve(String(item[1])), at: position(at),
          ...(turn === 90 || turn === 180 || turn === 270 ? { turn } : {}), ...(signal != null ? { signal } : {})
        })
        const own = [...properties(item).keys()].filter((key) => key !== 'Intersheetrefs' && !key.startsWith('Intersheet'))
        if (own.length > 0) leave('Fields of labels', own.length)
        break
      }
      case 'bus_alias':
        if (typeof item[1] === 'string') design.busGroups[item[1]] = (one(item, 'members') ?? []).slice(1).map(String)
        break
      case 'text':
      case 'text_box': {
        const size = sizeOf(item)
        const align = alignOf(item)
        const box = one(item, 'size')
        sheet.notes.push({
          text: resolve(String(item[1])), at: position(at), ...(angle(at) % 180 === 90 ? { turn: 90 as const } : {}),
          ...(align != null ? { align } : {}), ...(size != null ? { size } : {}), ...(box != null ? { box: position(box) } : {})
        })
        break
      }
      case 'symbol': {
        const found = symbols.get(word(item, 'lib_name') ?? '') ?? symbols.get(word(item, 'lib_id') ?? '')
        const fields = properties(item)
        if (found == null) {
          leave(`Parts without a symbol: ${textOf(fields.get('Reference'))}`)
          break
        }
        const { part, at: labels } = readPart(item, found, idFor(word(item, 'uuid') ?? ''), { resolve, projectName })
        sheet.parts.push(part)
        result.labelled.push({ part, at: labels })
        if (all(one(item, 'instances') ?? [], 'project').some((p) => all(p, 'path').some((path) => one(path, 'variant') != null))) leave('Variants of parts')
        break
      }
      case 'sheet': {
        const fields = properties(item)
        const uuid = word(item, 'uuid') ?? ''
        const omitted = omissions(item)
        const name = textOf(fields.get('Sheetname') ?? fields.get('Sheet name')) || 'Block'
        const block: Sheet['blocks'][number] = {
          id: idFor(uuid), sheet: '', name: resolve(name), at: position(at), size: position(one(item, 'size')),
          pins: all(item, 'pin').map((pin) => {
            const signal = SIGNAL[String(pin[2])]
            return { name: resolve(String(pin[1])), at: position(one(pin, 'at')), ...(signal != null ? { signal } : {}) }
          }),
          ...(omitted.length > 0 ? { leaveOut: omitted } : {})
        }
        sheet.blocks.push(block)
        result.blocks.push({ block, uuid, file: String((fields.get('Sheetfile') ?? fields.get('Sheet file'))?.[2] ?? '') })
        const own = [...fields.keys()].filter((key) => !/^Sheet ?(name|file)$/.test(key))
        if (own.length > 0) leave('Fields of blocks', own.length)
        break
      }
      default: {
        const found = shape(item, position)
        if (found != null) sheet.drawings.push(found)
        else leave(NAMES[item[0]] ?? `“${item[0].replaceAll('_', ' ')}”`)
      }
    }
  }
  return result
}

const omissions = (item: Sx[]): NonNullable<PlacedPart['leaveOut']> => [
  ...(word(item, 'dnp') === 'yes' ? (['fitting'] as const) : []),
  ...(word(item, 'in_bom') === 'no' ? (['parts-list'] as const) : []),
  ...(word(item, 'on_board') === 'no' ? (['board'] as const) : []),
  ...(word(item, 'exclude_from_sim') === 'yes' ? (['simulation'] as const) : [])
]

function readPart(item: Named, { id: partId, kept }: ReadSymbol, id: string, { resolve, projectName }: Pick<Reading, 'resolve' | 'projectName'>): SheetFile['labelled'][number] {
  const at = one(item, 'at')
  const fields = properties(item)
  const turn = angle(at)
  const mirror = word(item, 'mirror')
  const unit = Number(word(item, 'unit') ?? 1)
  const style = Number(word(item, 'body_style') ?? word(item, 'convert') ?? 1)
  const ref = textOf(fields.get('Reference'))
  const value = resolve(textOf(fields.get('Value')))
  const footprint = textOf(fields.get('Footprint'))
  const known = kept.value.fields ?? {}
  const own = [...fields].filter(([key]) => !ORDINARY.has(key)).map(([key, field]) => [key, resolve(textOf(field))] as const).filter(([key, text]) => text !== (known[key] ?? ''))
  const roles = all(item, 'pin').flatMap((pin) => {
    const role = word(pin, 'alternate')
    return role != null ? [[String(pin[1]), role] as const] : []
  })
  const omitted = omissions(item)
  const place = (field: Named | undefined): PartText | undefined => {
    if (field == null) return undefined
    const fieldAngle = angle(one(field, 'at')) % 180
    const isUpright = (fieldAngle + turn) % 180 !== 0
    // KiCad turns the box of the text with the part, but the letters stay readable
    const justify: Sx[] = one(effectsOf(field), 'justify') ?? []
    const [along, across] = [justify.includes('left') ? 1 : justify.includes('right') ? -1 : 0, justify.includes('bottom') ? -1 : justify.includes('top') ? 1 : 0]
    const [x, y] = turned(fieldAngle === 0 ? [along, across] : [across, -along], { turn: turn === 90 || turn === 180 || turn === 270 ? turn : undefined, mirror: mirror === 'x' || mirror === 'y' ? mirror : undefined })
    const [ahead, aside] = isUpright ? [-y, x] : [x, y]
    const [left, top] = position(one(field, 'at'))
    const half = (aside * (sizeOf(field) ?? 1.27)) / 2
    return {
      at: isUpright ? [tidy(left + half), top] : [left, tidy(top + half)], ...(isUpright ? { turn: 90 as const } : {}),
      ...(ahead !== 0 ? { align: ahead > 0 ? ('left' as const) : ('right' as const) } : {}), ...(isHidden(field) ? { hide: true as const } : {})
    }
  }
  const supply = kept.value.supply != null
  const texts = { ...(supply ? {} : { ref: place(fields.get('Reference')) }), value: place(fields.get('Value')) }

  const labels = new Map<string, { ref: string; unit: number }>()
  const projects = all(one(item, 'instances') ?? [], 'project')
  // The same sheet can be in several projects, each with its own labels
  for (const project of [...projects].sort((a, b) => Number(a[1] === projectName) - Number(b[1] === projectName))) {
    for (const path of all(project, 'path')) labels.set(String(path[1]), { ref: word(path, 'reference') ?? ref, unit: Number(word(path, 'unit') ?? unit) })
  }
  const part: PlacedPart = {
    id, part: partId,
    ...(supply ? {} : { ref }),
    ...(value !== (kept.value.value ?? '') ? { value } : {}),
    at: position(at),
    ...(turn === 90 || turn === 180 || turn === 270 ? { turn } : {}),
    ...(mirror === 'x' || mirror === 'y' ? { mirror } : {}),
    ...(unit > 1 ? { unit } : {}),
    ...(style > 1 ? { style } : {}),
    ...(footprint !== '' && footprint !== kept.value.footprint ? { footprint } : {}),
    ...(own.length > 0 ? { fields: Object.fromEntries(own) } : {}),
    ...(roles.length > 0 ? { roles: Object.fromEntries(roles) } : {}),
    ...(omitted.length > 0 ? { leaveOut: omitted } : {}),
    texts
  }
  return { part, at: supply ? new Map() : labels }
}
