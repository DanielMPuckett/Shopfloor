import { readFileSync } from 'fs'
import { createRequire } from 'module'
import PDFDocument from 'pdfkit'
import { sheetUses, type CircuitDesign } from '../../../shared/circuit/design'
import { fontSize, paperSize, textRows, type Mark } from '../../../shared/circuit/draw'
import { areaOf, drawSheet, INK, PAPER_FILL } from '../../../shared/circuit/svg'

// ---------------------------------------------------------------------------
// A design as a PDF file with a page for each sheet. It is drawn as lines and
// letters, so it stays sharp at any size and its texts can be found.
// ---------------------------------------------------------------------------

const PER_MM = 72 / 25.4
/** Around the drawing, and below it for the line that says what this is. */
const MARGIN = 10
const FOOT = 8
const SIZES = ['A4', 'A3', 'A2', 'A1', 'A0'].map((name) => paperSize(name))

/**
 * The first one that has a letter is used. These are the fonts of the app in a form that pdfkit can take
 * apart, which it can't with .woff2 files. `build.files` in package.json leaves out the rest of the packages.
 */
const FONTS = {
  regular: '@expo-google-fonts/barlow-semi-condensed/400Regular/BarlowSemiCondensed_400Regular.ttf',
  bold: '@expo-google-fonts/barlow-semi-condensed/600SemiBold/BarlowSemiCondensed_600SemiBold.ttf',
  cyrillic: '@fontsource/geist-mono/files/geist-mono-cyrillic-400-normal.woff'
}
type FontName = keyof typeof FONTS

/** What the fonts have no letter for, which shows as "?". */
export interface Pdf {
  bytes: Buffer
  missing: string[]
}

type Page = InstanceType<typeof PDFDocument>
/** What pdfkit has for the font in use, which its types leave out. */
type WithFont = Page & { _font: { font: { hasGlyphForCodePoint: (code: number) => boolean } } }

export async function designPdf(design: CircuitDesign): Promise<Pdf> {
  const doc = new PDFDocument({ autoFirstPage: false, info: { Title: design.name, Creator: 'Shopfloor' } })
  const chunks: Buffer[] = []
  const done = new Promise<void>((ended, reject) => doc.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', ended).on('error', reject))
  const { resolve } = createRequire(import.meta.url)
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, readFileSync(resolve(file)))
  const missing = new Set<string>()
  const known = new Map<string, FontName | null>()
  const fontFor = (letter: string, isBold: boolean): FontName => {
    const key = `${String(isBold)} ${letter}`
    let found = known.get(key)
    if (found === undefined) {
      found = ([isBold ? 'bold' : 'regular', 'cyrillic'] as const).find((name) => (doc.font(name) as WithFont)._font.font.hasGlyphForCodePoint(letter.codePointAt(0) ?? 0)) ?? null
      known.set(key, found)
    }
    if (found == null) missing.add(letter)
    return found ?? 'regular'
  }
  /** Pieces of a text that are in one font. */
  const pieces = (text: string, isBold: boolean): Array<{ font: FontName; text: string }> => {
    const all: Array<{ font: FontName; text: string }> = []
    for (const letter of text) {
      const font = fontFor(letter, isBold)
      const last = all[all.length - 1]
      const shown = known.get(`${String(isBold)} ${letter}`) == null ? '?' : letter
      if (last?.font === font) last.text += shown
      else all.push({ font, text: shown })
    }
    return all
  }

  const write = (mark: Extract<Mark, { kind: 'text' }>): void => {
    const [x] = mark.at
    const size = fontSize(mark.size)
    doc.save()
    if (mark.turn != null) doc.rotate(-90, { origin: [...mark.at] })
    doc.fillColor(INK[mark.role])
    for (const row of textRows(mark)) {
      const runs = row.runs.flatMap(({ text, style }) => pieces(text, mark.role === 'ref').map((piece) => ({ ...piece, style, size: style === 'sub' || style === 'super' ? size * 0.7 : size })))
      const widths = runs.map((run) => doc.font(run.font).fontSize(run.size).widthOfString(run.text))
      const long = widths.reduce((a, b) => a + b, 0)
      let left = x - (mark.align === 'middle' ? long / 2 : mark.align === 'end' ? long : 0)
      runs.forEach((run, i) => {
        const base = row.y + (run.style === 'sub' ? size * 0.2 : run.style === 'super' ? -size * 0.35 : 0)
        doc.font(run.font).fontSize(run.size).text(run.text, left, base, { lineBreak: false, baseline: 'alphabetic' })
        if (run.style === 'over') doc.moveTo(left, row.y - size * 0.82).lineTo(left + widths[i], row.y - size * 0.82).lineWidth(size * 0.06).strokeColor(INK[mark.role]).stroke()
        left += widths[i]
      })
    }
    doc.restore()
  }

  const draw = (mark: Mark): void => {
    if (mark.kind === 'text') return write(mark)
    if (mark.kind === 'circle') doc.circle(mark.at[0], mark.at[1], mark.radius)
    else {
      for (const step of mark.steps) {
        if (step[0] === 'M') doc.moveTo(step[1], step[2])
        else if (step[0] === 'L') doc.lineTo(step[1], step[2])
        else if (step[0] === 'C') doc.bezierCurveTo(step[1], step[2], step[3], step[4], step[5], step[6])
        else doc.closePath()
      }
    }
    doc.lineWidth(mark.width).lineCap('round').lineJoin('round')
    const fill = mark.fill === 'line' ? INK[mark.role] : mark.fill === 'paper' ? PAPER_FILL : null
    if (fill != null && mark.width > 0) doc.fillAndStroke(fill, INK[mark.role])
    else if (fill != null) doc.fill(fill)
    else if (mark.width > 0) doc.stroke(INK[mark.role])
  }

  const uses = sheetUses(design)
  uses.forEach((use, i) => {
    const sheet = design.sheets[use.sheet]
    const marks = drawSheet(design, use)
    const { left, top, right, bottom } = areaOf(design, use, marks, 0)
    const [w, h] = [right - left, bottom - top]
    const fits = ([pw, ph]: readonly [number, number]): boolean => w <= pw - 2 * MARGIN && h <= ph - 2 * MARGIN - FOOT
    // On the paper it was drawn for, or else on the smallest that holds it in its real size
    const own = paperSize(sheet.paper)
    const paper = (sheet.paper != null && fits(own) ? own : SIZES.find(fits)) ?? SIZES[SIZES.length - 1]
    const scale = Math.min(1, (paper[0] - 2 * MARGIN) / w, (paper[1] - 2 * MARGIN - FOOT) / h)
    doc.addPage({ size: [paper[0] * PER_MM, paper[1] * PER_MM], margin: 0 })
    doc.scale(PER_MM)
    doc.save()
    doc.translate((paper[0] - w * scale) / 2 - left * scale, (paper[1] - FOOT - h * scale) / 2 - top * scale).scale(scale)
    marks.forEach(draw)
    doc.restore()
    const foot = (text: string, x: number, align: 'start' | 'end'): void => write({ kind: 'text', role: 'note', at: [x, paper[1] - MARGIN], text, size: 2.2, align, sits: 'middle' })
    foot([design.name, ...(use.names.length > 0 ? use.names : [sheet.name])].join(' / '), MARGIN, 'start')
    foot(`${i + 1} / ${uses.length}`, paper[0] - MARGIN, 'end')
  })
  doc.end()
  await done
  return { bytes: Buffer.concat(chunks), missing: [...missing] }
}
