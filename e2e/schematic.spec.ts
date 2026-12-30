import { existsSync, readFileSync, writeFileSync } from 'fs'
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
