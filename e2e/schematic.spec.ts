import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { expect, type Page } from '@playwright/test'
import { parse } from 'yaml'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

interface SavedSheet {
  parts?: Array<{ ref?: string; part: string; at: [number, number]; turn?: number }>
  wires?: unknown[]
}

async function open(page: Page, projectDir: string): Promise<void> {
  await page.evaluate(async (dir) => {
    const project = await window.shopfloor.projects.register(dir)
    window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
    window.location.hash = `#/projects/${project.id}/tools/schematic-editor`
  }, projectDir)
}

test('a person draws a circuit with the mouse, and changes it with the keyboard', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/schematic-${name}.png` })
  }
  const file = path.join(projectDir, 'circuits', 'lamp.circuit.yaml')
  const sheet = (): SavedSheet => (parse(readFileSync(file, 'utf8')) as { sheets: { main: SavedSheet } }).sheets.main
  const drawing = page.getByRole('application', { name: 'Drawing of Lamp' })
  const details = page.getByRole('complementary', { name: 'Details' })
  try {
    await open(page, projectDir)
    await page.getByRole('button', { name: 'New schematic' }).click()
    await page.getByLabel('Name').fill('Lamp')
    await page.getByRole('button', { name: 'Create' }).click()
    await expect(drawing).toBeVisible()
    await shot('empty')

    const area = await drawing.boundingBox()
    if (area == null) throw new Error('The drawing has no size')
    const [x, y] = [area.x + area.width / 2, area.y + area.height / 2]
    const place = async (name: string, dx: number, dy: number): Promise<void> => {
      await page.getByRole('button', { name: `Place ${name}`, exact: true }).click()
      await page.mouse.move(x + dx, y + dy)
      if (name === 'LED') await shot('placing')
      await page.mouse.click(x + dx, y + dy)
    }
    await place('Battery', -200, 0)
    await place('Resistor', 0, -120)
    await page.keyboard.press('r')
    await expect.poll(() => sheet().parts?.[1].turn).toBe(90)
    await place('LED', 200, 0)
    await expect(details.getByRole('heading', { name: 'LED' })).toBeVisible()
    await shot('placed')

    // From pin to pin, with the keyboard alone
    const wire = async (from: string, to: number): Promise<void> => {
      await page.keyboard.press('Escape')
      for (let i = 0; i < 10 && !(await details.getByRole('button', { name: `Wire from ${from}` }).isVisible()); i++) await page.keyboard.press('n')
      await details.getByRole('button', { name: `Wire from ${from}` }).click()
      for (let i = 0; i < to; i++) await page.keyboard.press('n')
      await page.keyboard.press('Enter')
    }
    // Pins in order: BT1 1, BT1 2, D1 1, D1 2, R1 1, R1 2
    await wire('BT1 pin 1', 4)
    await wire('R1 pin 2', 4)
    await wire('D1 pin 1', 5)
    await expect.poll(() => sheet().wires?.length).toBe(3)
    await drawing.focus()
    await page.keyboard.press('Escape')
    await page.keyboard.press('n')
    await page.keyboard.press('n')
    await expect(details.getByText(/R1 pin 2/)).toBeVisible()
    await shot('wired')

    // Its wires follow a part, and every change can be undone
    const before = readFileSync(file, 'utf8')
    await page.keyboard.press('m')
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
    await shot('moving')
    await page.keyboard.press('Enter')
    await expect.poll(() => readFileSync(file, 'utf8')).not.toBe(before)
    await expect(details.getByText(/R1 pin 2/)).toBeVisible()
    await page.keyboard.press('Control+z')
    await expect.poll(() => readFileSync(file, 'utf8')).toBe(before)
    await page.keyboard.press('Control+d')
    await expect.poll(() => sheet().parts?.map((p) => p.ref)).toContain('D2')
    await page.keyboard.press('Delete')
    await expect.poll(() => readFileSync(file, 'utf8')).toBe(before)

    // Another program changed it while this screen has nothing unsaved
    writeFileSync(file, before.replace('name: Lamp', 'name: Reading lamp'))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('application', { name: 'Drawing of Reading lamp' })).toBeVisible()
    await shot('done')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a person makes a block and uses it twice', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const file = path.join(projectDir, 'circuits', 'filters.circuit.yaml')
  const saved = (): string => readFileSync(file, 'utf8')
  const details = page.getByRole('complementary', { name: 'Details' })
  const toolbar = page.getByRole('toolbar', { name: 'Drawing' })
  const put = async (keys: string[] = []): Promise<void> => {
    await expect(page.getByRole('application')).toBeFocused()
    for (const key of keys) await page.keyboard.press(key)
    await page.keyboard.press('Enter')
  }
  try {
    await open(page, projectDir)
    await page.getByRole('button', { name: 'New schematic' }).click()
    await page.getByLabel('Name').fill('Filters')
    await page.getByRole('button', { name: 'Create' }).click()

    await toolbar.getByRole('button', { name: 'Block' }).click()
    await page.getByLabel('Name').last().fill('Left')
    await page.getByRole('button', { name: 'Choose its place' }).click()
    await put()
    await details.getByRole('button', { name: 'Open sheet' }).click()
    await expect(page.getByRole('application', { name: 'Drawing of Filters, Left' })).toBeVisible()
    await page.getByRole('button', { name: 'Place Resistor', exact: true }).click()
    await put()
    // Its label goes on the upper pin
    await toolbar.getByRole('button', { name: 'Label' }).click()
    await page.getByLabel('Name').last().fill('IN')
    await page.getByRole('button', { name: 'Choose its place' }).click()
    await put(['ArrowUp', 'ArrowUp', 'ArrowUp'])
    await expect(details.getByLabel('Label')).toHaveValue('IN')
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/schematic-inside.png` })

    await page.getByRole('navigation', { name: 'Sheets that lead here' }).getByRole('button', { name: 'Main' }).click()
    await toolbar.getByRole('button', { name: 'Block' }).click()
    await page.getByLabel('Name').last().fill('Right')
    await page.getByRole('combobox', { name: 'Sheet' }).click()
    await page.getByRole('option', { name: 'Left' }).click()
    await page.getByRole('button', { name: 'Choose its place' }).click()
    await put(Array.from({ length: 4 }, () => 'Shift+ArrowDown'))
    await expect(details.getByText('Used 2 times. A change in it changes all of them.')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/schematic-blocks.png` })
    await expect.poll(saved).toContain('ref: R2')

    await page.keyboard.press('Escape')
    await details.getByRole('region', { name: 'Sheets' }).getByRole('button', { name: 'Right' }).click()
    await expect(details.getByRole('button', { name: /^R2/ })).toBeVisible()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a person finds the mistakes in a circuit and repairs one', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/schematic-${name}.png` })
  }
  const pins = [{ number: '1', name: 'IN', kind: 'input' }, { number: '2', name: 'OUT', kind: 'output' }]
  const file = path.join(projectDir, 'gates.circuit.yaml')
  const [g, [x, y]] = [1.27, [40, 40]]
  try {
    writeFileSync(file, JSON.stringify({
      format: 1,
      name: 'Gates',
      library: { part: { gate: { name: 'Gate', version: 1, value: { prefix: 'U', pins } } } },
      sheets: {
        main: { name: 'Main', parts: [{ id: 'a', part: 'gate', ref: 'U1', at: [x * g, y * g] }, { id: 'b', part: 'gate', ref: 'U2', at: [x * g, (y + 16) * g] }], blocks: [{ id: 'c', sheet: 'more', name: 'More', at: [(x + 30) * g, y * g], size: [20 * g, 10 * g] }] },
        more: { name: 'More', parts: [{ id: 'a', part: 'gate', ref: 'U3', at: [x * g, y * g] }] }
      }
    }))
    await open(page, projectDir)
    await page.getByRole('list', { name: 'Schematics' }).getByRole('button', { name: /Gates/ }).click()
    const drawing = page.getByRole('application', { name: /^Drawing of Gates/ })
    const details = page.getByRole('complementary', { name: 'Details' })
    await expect(drawing).toBeVisible()
    await page.getByRole('button', { name: 'Check wiring' }).click()
    // Two pins of three gates, and an open input has no signal either
    await expect(page.getByText('9 errors in the wiring')).toBeVisible()
    await expect(drawing.locator('[data-problem]')).toHaveCount(6)
    await shot('check')

    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByText('1 of 9')).toBeVisible()
    await expect(page.getByRole('note')).toContainText('of U1')
    await shot('check-one')
    // The last one is inside the block
    await page.getByRole('button', { name: 'Previous' }).click()
    await expect(page.getByRole('application', { name: 'Drawing of Gates, More' })).toBeVisible()
    await expect(page.getByRole('note')).toContainText('of U3')
    await shot('check-block')

    // An output that nothing uses is fine once a person says so
    await page.getByRole('button', { name: /Pin 2 \(OUT\) of U3/ }).click()
    await drawing.focus()
    await page.keyboard.press('q')
    await expect(page.getByText('8 errors in the wiring')).toBeVisible()

    // A rule can count less in this schematic
    await page.getByRole('button', { name: /Input without a signal.*U3/ }).click()
    await details.getByRole('combobox', { name: 'In this schematic it counts as' }).click()
    await page.getByRole('option', { name: 'Nothing' }).click()
    await expect(page.getByText('5 errors in the wiring')).toBeVisible()
    await expect.poll(() => readFileSync(file, 'utf8')).toContain('no-signal: off')
    await expect(details.getByRole('button', { name: 'Turn on Input without a signal' })).toBeVisible()
    await shot('check-off')
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(drawing.locator('[data-problem]')).toHaveCount(0)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a person draws a symbol, uses it, changes it, and takes in one from KiCad', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/symbol-${name}.png` })
  }
  const file = path.join(projectDir, 'circuits', 'horn.circuit.yaml')
  interface Saved { library: { part: Record<string, { name: string; version: number; value: { pins: unknown[]; footprint?: string; symbol?: { pins: Array<{ at: [number, number] }>; shapes: Array<{ kind: string }> } } }> } }
  const kept = (): Saved['library']['part'][string][] => Object.values((parse(readFileSync(file, 'utf8')) as Saved).library?.part ?? {})
  const details = page.getByRole('complementary', { name: 'Details' })
  const toolbar = page.getByRole('toolbar', { name: 'Symbol' })
  try {
    await open(page, projectDir)
    await page.getByRole('button', { name: 'New schematic' }).click()
    await page.getByLabel('Name').fill('Horn')
    await page.getByRole('button', { name: 'Create' }).click()

    // Drawn with the mouse: the box goes away, and a circle with two pins comes
    await page.getByRole('button', { name: 'New part' }).click()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Buzzer')
    const symbol = page.getByRole('application', { name: 'Symbol of Buzzer' })
    await shot('new')
    await symbol.focus()
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Delete')
    const area = await symbol.boundingBox()
    if (area == null) throw new Error('The drawing has no size')
    const [x, y] = [area.x + area.width / 2, area.y + area.height / 2]
    await toolbar.getByRole('button', { name: 'Circle' }).click()
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 60, y, { steps: 4 })
    await shot('circle')
    await page.mouse.up()
    for (const dx of [-140, 140]) {
      await toolbar.getByRole('button', { name: 'Pin' }).click()
      await page.mouse.click(x + dx, y)
    }
    await expect(page.getByRole('group', { name: 'What is selected' }).getByText('Pin 2')).toBeVisible()
    await shot('drawn')
    await page.getByRole('button', { name: 'Save part' }).click()

    const drawing = page.getByRole('application', { name: 'Drawing of Horn' })
    await expect(page.getByText('Choose a place for Buzzer')).toBeVisible()
    await drawing.focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => kept().map((p) => [p.name, p.version, p.value.pins.length, p.value.symbol?.shapes.map((s) => s.kind), p.value.footprint])).toEqual([['Buzzer', 1, 2, ['circle'], undefined]])
    await shot('placed')

    // Changed in the library, and then here
    await details.getByRole('button', { name: 'Edit part' }).click()
    await symbol.focus()
    await page.keyboard.press('t')
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: 'Text' }).fill('BZ')
    await shot('text')
    await page.getByRole('button', { name: 'Save part' }).click()
    await details.getByRole('button', { name: 'Update' }).click()
    await expect.poll(() => kept().map((p) => [p.version, p.value.symbol?.shapes.map((s) => s.kind)])).toEqual([[2, ['circle', 'text']]])

    // A library of KiCad
    const library = path.join(projectDir, 'Sensors.kicad_sym')
    const one = (name: string): string => `(symbol "${name}" (property "Reference" "U" (at 0 0 0)) (property "Value" "${name}" (at 0 0 0)) (property "Description" "Measures ${name}" (at 0 0 0))
      (symbol "${name}_0_1" (rectangle (start -7.62 5.08) (end 7.62 -5.08) (stroke (width 0.254)) (fill (type background))))
      (symbol "${name}_1_1" (pin input line (at -10.16 0 0) (length 2.54) (name "IN") (number "1")) (pin output line (at 10.16 0 180) (length 2.54) (name "OUT") (number "2"))))`
    writeFileSync(library, `(kicad_symbol_lib (version 20251024) (generator "test") ${['BME280', 'DHT22', 'TMP36'].map(one).join('\n')})`)
    await electronApp.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
    }, library)
    await page.getByRole('button', { name: 'Parts library', exact: true }).click()
    await page.getByRole('button', { name: 'Import' }).click()
    await page.getByRole('menuitem', { name: 'To this project' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add parts from Sensors.kicad_sym' })
    await dialog.getByRole('checkbox', { name: 'DHT22' }).check()
    await shot('import')
    await dialog.getByRole('button', { name: 'Add 1 part' }).click()
    await expect(page.getByRole('img', { name: 'Symbol of DHT22' })).toBeVisible()
    await shot('imported')
    await page.getByRole('button', { name: 'Back to the schematic' }).click()
    await page.getByRole('button', { name: 'Place DHT22', exact: true }).click()
    await page.keyboard.press('ArrowDown')
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowDown')
    await page.keyboard.press('Enter')
    await expect.poll(() => kept().map((p) => p.name)).toEqual(['Buzzer', 'DHT22'])
    await shot('both')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a person gets a schematic out for other programs and for paper', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const out = path.join(projectDir, 'out')
  mkdirSync(out)
  const pins = [{ number: '1', name: 'IN', kind: 'input' }, { number: '2', name: 'OUT', kind: 'output' }]
  try {
    writeFileSync(path.join(projectDir, 'gates.circuit.yaml'), JSON.stringify({
      format: 1, name: 'Gates', library: { part: { gate: { name: 'Gate', version: 1, value: { prefix: 'U', value: '10 kΩ', pins } } } },
      sheets: { main: { name: 'Main', parts: [{ id: 'a', part: 'gate', ref: 'U1', at: [50.8, 50.8] }, { id: 'b', part: 'gate', ref: 'U2', at: [101.6, 50.8] }], wires: [[[58.42, 50.8], [93.98, 50.8]]] } }
    }))
    await electronApp.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [folder] })
      dialog.showSaveDialog = ((options: { defaultPath?: string }) => Promise.resolve({ canceled: false, filePath: `${folder}/${(options.defaultPath ?? '').split(/[\\/]/).pop() ?? ''}` })) as unknown as typeof dialog.showSaveDialog
    }, out)
    await open(page, projectDir)
    await page.getByRole('list', { name: 'Schematics' }).getByRole('button', { name: /Gates/ }).click()
    for (const [what, file] of [['PDF of all sheets', 'gates.pdf'], ['Picture of this sheet, PNG', 'gates.png'], ['Picture of this sheet, SVG', 'gates.svg'], ['KiCad project', 'gates/gates.kicad_sch'], ['KiCad netlist', 'gates.net']]) {
      await page.getByRole('button', { name: 'Export', exact: true }).click()
      if (what.startsWith('PDF') && process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/schematic-export.png` })
      await page.getByRole('menuitem', { name: what }).click()
      await expect.poll(() => existsSync(path.join(out, file))).toBe(true)
    }
    const png = readFileSync(path.join(out, 'gates.png'))
    if (process.env.SHOTS != null) writeFileSync(`${process.env.SHOTS}/gates.png`, png)
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    // 12 dots for each millimetre
    expect(png.readUInt32BE(16)).toBeGreaterThan(600)
    expect(readFileSync(path.join(out, 'gates.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a sheet with 500 parts stays smooth', async ({ page, electronApp }) => {
  test.setTimeout(180_000)
  const { projectDir, cleanup } = await createTempProject()
  try {
    const value = { value: '10 kΩ', prefix: 'R', pins: [{ number: '1', name: '', kind: 'passive' }, { number: '2', name: '', kind: 'passive' }] }
    const at = (i: number): [number, number] => [(i % 25) * 38.1, Math.floor(i / 25) * 12.7]
    const parts = Array.from({ length: 500 }, (_, i) => ({ id: `p${i}`, part: 'resistor', ref: `R${i + 1}`, at: at(i) }))
    // Each is connected to the next one in its row
    const wires = parts.flatMap((_, i) => (i % 25 === 24 ? [] : [[[at(i)[0] + 7.62, at(i)[1]], [at(i)[0] + 30.48, at(i)[1]]]]))
    writeFileSync(path.join(projectDir, 'large.circuit.yaml'), JSON.stringify({ format: 1, name: 'Large', library: { part: { resistor: { name: 'Resistor', version: 1, value } } }, sheets: { main: { name: 'Main', parts, wires } } }))
    await open(page, projectDir)
    await page.getByRole('list', { name: 'Schematics' }).getByRole('button', { name: /Large/ }).click()
    const drawing = page.getByRole('application', { name: 'Drawing of Large' })
    await expect(drawing).toBeVisible()
    await page.getByRole('complementary', { name: 'Details' }).getByRole('button', { name: /^R263/ }).click()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/schematic-large.png` })

    // How long the page needs for each step of the mouse or keyboard
    const longest = async (what: string, act: () => Promise<void>): Promise<number> => {
      await page.evaluate(() => {
        const store = window as unknown as { frames: number[]; watching: boolean }
        store.frames = []
        store.watching = true
        let last = performance.now()
        const step = (now: number): void => {
          store.frames.push(now - last)
          last = now
          if (store.watching) requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      })
      await act()
      const frames = await page.evaluate(() => {
        const store = window as unknown as { frames: number[]; watching: boolean }
        store.watching = false
        return store.frames
      })
      const sorted = [...frames].sort((a, b) => a - b)
      const usual = sorted[Math.floor(sorted.length * 0.9)]
      process.stdout.write(`${what}: ${frames.length} frames, 9 of 10 within ${usual.toFixed(0)} ms, longest ${sorted[sorted.length - 1].toFixed(0)} ms\n`)
      return usual
    }
    const area = await drawing.boundingBox()
    if (area == null) throw new Error('The drawing has no size')
    const middle = [area.x + area.width / 2, area.y + area.height / 2] as const
    const moving = await longest('moving a part', async () => {
      await drawing.focus()
      await page.keyboard.press('m')
      for (let i = 0; i < 40; i++) await page.keyboard.press(i % 2 === 0 ? 'ArrowRight' : 'ArrowDown')
      await page.keyboard.press('Enter')
    })
    const panning = await longest('moving the sheet', async () => {
      await page.mouse.move(...middle)
      await page.mouse.down({ button: 'middle' })
      await page.mouse.move(middle[0] + 200, middle[1] + 100, { steps: 40 })
      await page.mouse.up({ button: 'middle' })
    })
    const zooming = await longest('zooming', async () => {
      for (let i = 0; i < 20; i++) await page.mouse.wheel(0, i < 10 ? 100 : -100)
    })
    // Generous, for computers that draw without a graphics card
    for (const usual of [moving, panning, zooming]) expect(usual).toBeLessThan(150)
    expect(existsSync(path.join(projectDir, 'large.circuit.yaml'))).toBe(true)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a beginner lights an LED in the lesson, and repairs a mistake', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/schematic-lesson-${name}.png` })
  }
  const file = path.join(projectDir, 'circuits', 'lamp.circuit.yaml')
  const drawing = page.getByRole('application', { name: 'Drawing of Lamp' })
  const lesson = page.getByRole('complementary', { name: 'Lesson' })
  const next = lesson.getByRole('button', { name: 'Next' })
  const goOn = async (): Promise<void> => {
    await expect(lesson.getByText('You did it')).toBeVisible()
    await next.click()
  }
  /** Clicks this far from a part, in millimetres. */
  const clickAt = async (ref: string, dx: number, dy: number): Promise<void> => {
    const part = (parse(readFileSync(file, 'utf8')) as { sheets: { main: SavedSheet } }).sheets.main.parts?.find((p) => p.ref === ref)
    await drawing.scrollIntoViewIfNeeded()
    const area = await drawing.boundingBox()
    const [left, top, width] = ((await drawing.getAttribute('viewBox')) ?? '').split(' ').map(Number)
    if (part == null || area == null) throw new Error(`${ref} is not on the drawing`)
    const scale = area.width / width
    await page.mouse.click(area.x + (part.at[0] + dx - left) * scale, area.y + (part.at[1] + dy - top) * scale)
  }
  try {
    await page.evaluate(async (dir) => {
      await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = '#/learn'
    }, projectDir)
    await page.getByRole('listitem', { name: 'Light an LED, and find a mistake' }).getByRole('button').click()
    await next.click()

    await expect(next).toBeDisabled()
    await page.getByRole('button', { name: 'New schematic' }).click()
    await page.getByLabel('Name').fill('Lamp')
    await page.getByRole('button', { name: 'Create' }).click()
    await goOn()

    for (const [name, x, y] of [['Battery', 0.25, 0.5], ['Resistor', 0.5, 0.25], ['LED', 0.75, 0.5]] as const) {
      await expect(next).toBeDisabled()
      await page.getByRole('button', { name: `Place ${name}`, exact: true }).click()
      // A small window scrolls between the parts and the drawing
      await drawing.scrollIntoViewIfNeeded()
      const area = await drawing.boundingBox()
      if (area == null) throw new Error('The drawing has no size')
      await page.mouse.click(area.x + area.width * x, area.y + area.height * y)
    }
    await shot('parts')
    await goOn()

    await expect.poll(() => readFileSync(file, 'utf8')).toContain('D1')
    await clickAt('R1', 0, 0)
    await page.getByRole('complementary', { name: 'Details' }).getByLabel('Value').fill('100')
    await page.keyboard.press('Enter')
    await goOn()

    await clickAt('BT1', 0, -5.08)
    await clickAt('R1', 0, -3.81)
    await expect(next).toBeDisabled()
    await clickAt('R1', 0, 3.81)
    await clickAt('D1', 3.81, 0)
    await goOn()

    await expect(next).toBeDisabled()
    await page.getByRole('button', { name: 'Check wiring' }).click()
    await shot('mistake')
    await goOn()

    await expect(next).toBeDisabled()
    await clickAt('D1', -3.81, 0)
    await clickAt('BT1', 0, 5.08)
    await shot('repaired')
    await goOn()
    await lesson.getByRole('button', { name: 'Finish' }).click()
    await expect(lesson.getByText('You finished this lesson.')).toBeVisible()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
