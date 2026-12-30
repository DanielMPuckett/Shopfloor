import { expect, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { parse } from 'yaml'
import { exampleCapture } from '../src/shared/capture/example'
import { SAMPLE_CAPTURE, SAMPLE_CIRCUIT, SAMPLE_LABEL, SAMPLE_NAME, SAMPLE_TASK, sampleCircuit } from '../src/shared/sample-project'
import { test } from './fixtures/electron-app'

// One task goes through the Work board, the Schematic editor and the Packet
// analyzer, with an agent that repairs what the wiring check finds (#138).

const git = (project: string, ...args: string[]): string => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' }).trim()
const labelsOf = (yaml: string): string[] => (parse(yaml) as { sheets: { main: { labels: Array<{ name: string }> } } }).sheets.main.labels.map((l) => l.name)
const shot = async (page: Page, name: string): Promise<void> => {
  if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/three-tools-${name}.png` })
}

/** Makes the sample project as a person would. */
async function makeSample(page: Page, model = 'tinyllama'): Promise<void> {
  await page.getByRole('button', { name: 'Try a sample' }).click()
  const form = page.getByRole('form', { name: 'Sample project' })
  await form.getByRole('combobox', { name: 'Model' }).click()
  await page.getByRole('option', { name: model }).click()
  await form.getByRole('button', { name: 'Make it' }).click()
  await expect(page.getByRole('region', { name: 'Backlog', exact: true }).getByRole('listitem', { name: SAMPLE_TASK.title })).toBeVisible()
}

async function start(page: Page): Promise<void> {
  await page.getByRole('button', { name: `Actions for ${SAMPLE_TASK.title}` }).click()
  await page.getByRole('menuitem', { name: /^Start/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start' }).click()
  await page.getByRole('button', { name: 'Pipelines' }).click()
}

const step = (page: Page, name: string): Locator => page.getByRole('button', { name: new RegExp(`^${name}, `) })
const result = (page: Page): Locator => page.getByRole('region', { name: 'Result' })
const run = (page: Page): Locator => page.getByRole('region', { name: 'Run', exact: true })

/** Every step of the run in its order, also those that ran more than once. */
const stepsOf = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const [{ id, path: dir }] = await window.shopfloor.projects.list()
    const [task] = await window.shopfloor.tasks.list(id)
    const latest = await window.shopfloor.runs.get(task.id)
    return latest != null ? (await window.shopfloor.waves.getSteps(latest.id, dir)).map((s) => `${s.stepName}: ${s.status}`) : []
  })

async function inDocuments(body: (project: string, documents: string) => Promise<void>): Promise<void> {
  const documents = mkdtempSync(path.join(tmpdir(), 'shopfloor-documents-'))
  try {
    await body(path.join(documents, 'Shopfloor', SAMPLE_NAME), documents)
  } finally {
    rmSync(documents, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}

test('one task goes through three tools, and a failed check sends it back to the agent', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  await inDocuments(async (project, documents) => {
    try {
      await electronApp.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)
      await makeSample(page)
      await start(page)
      await expect(run(page).getByText('Is the light repaired?', { exact: false })).toBeVisible({ timeout: 60_000 })
      await shot(page, 'waits')

      // Every step shows what it found and returned
      await step(page, 'is it ready').click()
      await expect(result(page)).toContainText('Ready to start: 1')
      await step(page, 'repair').click()
      await shot(page, 'repair')
      await step(page, 'check the wiring').click()
      await expect(result(page)).toContainText('No problems in the wiring')
      await result(page).getByRole('button', { name: /Garden station$/ }).click()
      await expect(page.getByRole('application', { name: 'Drawing of Garden station' })).toBeVisible()
      await expect(page.getByText('Saved in the copy of the run')).toBeVisible()
      await shot(page, 'circuit')
      await page.getByRole('button', { name: 'Pipelines' }).click()
      await step(page, 'check the traffic').click()
      await expect(result(page)).toContainText('Nothing went wrong in station.pcapng')
      await result(page).getByRole('button', { name: /station\.pcapng$/ }).click()
      await expect(page.getByRole('grid', { name: 'Packets' })).toContainText('garden.example')
      await shot(page, 'traffic')

      await page.getByRole('button', { name: 'Pipelines' }).click()
      await run(page).getByRole('button', { name: 'Approve', exact: true }).click()
      await expect(run(page)).toContainText('Done', { timeout: 30_000 })
      // The wiring check failed once, and passed after the agent came back to it
      expect(await stepsOf(page)).toEqual(['is it ready: complete', 'repair: complete', 'check the wiring: failed', 'repair: complete', 'check the wiring: complete', 'check the traffic: complete', 'look at it: complete'])
      const branch = (): string => git(project, 'branch', '--list', 'shopfloor/*', '--format=%(refname:short)')
      await expect.poll(() => labelsOf(git(project, 'show', `${branch()}:${SAMPLE_CIRCUIT}`))).toEqual([SAMPLE_LABEL.right, SAMPLE_LABEL.right])
      expect(git(project, 'show', `${branch()}:notes.md`)).toBe('I corrected the label.')
      await page.getByRole('button', { name: 'Board', exact: true }).click()
      await expect(page.getByRole('region', { name: 'In review', exact: true }).getByRole('listitem', { name: SAMPLE_TASK.title })).toBeVisible()
      await shot(page, 'board')
    } finally {
      await electronApp.close()
    }
  })
})

test('a person takes over from the agent, and repairs what a check returned in its tool', async ({ page, electronApp, mockOllama }) => {
  test.setTimeout(120_000)
  await inDocuments(async (project, documents) => {
    try {
      await electronApp.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)
      await makeSample(page)
      // The model never answers, so all of the work is the person's
      const letGo = mockOllama.hold()
      await start(page)
      const takeOver = run(page).getByRole('button', { name: 'Take over repair' })
      const didIt = run(page).getByRole('button', { name: 'I did this step' })
      await takeOver.click({ timeout: 30_000 })
      await didIt.click()

      // Nothing was repaired, so the check sends it back. What it returned opens in the copy of the run.
      await expect(takeOver).toBeVisible({ timeout: 30_000 })
      await step(page, 'check the wiring').click()
      await expect(result(page)).toContainText('2 warnings')
      await result(page).getByRole('button', { name: /Garden station$/ }).click()
      const drawing = page.getByRole('application', { name: /^Drawing of Garden station/ })
      await drawing.scrollIntoViewIfNeeded()
      const area = await drawing.boundingBox()
      const [left, top, width] = ((await drawing.getAttribute('viewBox')) ?? '').split(' ').map(Number)
      const at = sampleCircuit().sheets.main.labels.find((l) => l.name === SAMPLE_LABEL.wrong)?.at
      if (area == null || at == null) throw new Error('The label is not on the drawing')
      const scale = area.width / width
      await page.mouse.click(area.x + (at[0] + 2 - left) * scale, area.y + (at[1] - 1 - top) * scale)
      const label = page.getByRole('complementary', { name: 'Details' }).getByLabel('Label')
      await expect(label).toHaveValue(SAMPLE_LABEL.wrong)
      await label.fill(SAMPLE_LABEL.right)
      await label.press('Enter')
      await shot(page, 'by-hand')
      await page.getByRole('button', { name: 'Check wiring' }).click()
      await expect(page.getByText('Saved in the copy of the run')).toBeVisible()

      await page.getByRole('button', { name: 'Pipelines' }).click()
      await takeOver.click()
      await didIt.click()
      await expect(run(page).getByText('Is the light repaired?', { exact: false })).toBeVisible({ timeout: 60_000 })
      await expect(step(page, 'repair')).toHaveAccessibleName(/Done by you/)
      await run(page).getByRole('button', { name: 'Approve', exact: true }).click()
      await expect(run(page)).toContainText('Done', { timeout: 30_000 })
      const branch = (): string => git(project, 'branch', '--list', 'shopfloor/*', '--format=%(refname:short)')
      await expect.poll(() => labelsOf(git(project, 'show', `${branch()}:${SAMPLE_CIRCUIT}`))).toEqual([SAMPLE_LABEL.right, SAMPLE_LABEL.right])
      // The project itself changes only when the work is merged
      expect(labelsOf(readFileSync(path.join(project, SAMPLE_CIRCUIT), 'utf8'))).toEqual([SAMPLE_LABEL.right, SAMPLE_LABEL.wrong])
      letGo()
    } finally {
      await electronApp.close()
    }
  })
})

// real-agents.yml runs this one, with a model on the test machine itself. It needs no account and no key.
test('a real model repairs the circuit', async ({ page, electronApp }) => {
  const model = process.env.REAL_OLLAMA_MODEL
  test.skip(process.env.REAL_OLLAMA_URL == null || model == null, 'Needs a real Ollama')
  // Without a graphics card, each try takes 3 to 10 minutes
  test.setTimeout(35 * 60_000)
  await inDocuments(async (project, documents) => {
    try {
      await electronApp.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)
      await makeSample(page, model)
      await start(page)
      const gate = run(page).getByText('Is the light repaired?', { exact: false })
      const ended = run(page).getByRole('button', { name: 'Close run' })
      await expect(gate.or(ended)).toBeVisible({ timeout: 30 * 60_000 })
      // Says how often it was sent back, also when it never got there
      const steps = (await stepsOf(page)).join('\n')
      process.stdout.write(`${steps}\n`)
      await expect(gate, steps).toBeVisible()
      await step(page, 'repair').click()
      await expect(result(page)).toContainText('Used Check the wiring')
      await step(page, 'check the wiring').click()
      await expect(result(page).getByRole('button', { name: /Garden station$/ })).toBeVisible()
      await run(page).getByRole('button', { name: 'Approve', exact: true }).click()
      const branch = (): string => git(project, 'branch', '--list', 'shopfloor/*', '--format=%(refname:short)')
      await expect.poll(() => new Set(labelsOf(git(project, 'show', `${branch()}:${SAMPLE_CIRCUIT}`))).size, { timeout: 30_000 }).toBe(1)
    } finally {
      await electronApp.close()
    }
  })
})

test('a failed check in a tool stops the run', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  await inDocuments(async (project, documents) => {
    try {
      await electronApp.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)
      await makeSample(page)
      // A capture in which a connection is refused
      writeFileSync(path.join(project, SAMPLE_CAPTURE), exampleCapture())
      git(project, 'commit', '-qam', 'Another recording')
      await start(page)
      await expect(run(page)).toContainText('check the traffic: ', { timeout: 60_000 })
      await step(page, 'check the traffic').click()
      await expect(result(page)).toContainText('3 connections that failed')
      await shot(page, 'stopped')
      expect(labelsOf(readFileSync(path.join(project, SAMPLE_CIRCUIT), 'utf8'))).toEqual([SAMPLE_LABEL.right, SAMPLE_LABEL.wrong])
    } finally {
      await electronApp.close()
    }
  })
})
