import { expect } from '@playwright/test'
import { readFileSync } from 'fs'
import path from 'path'
import { parse } from 'yaml'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a pipeline built on the flowchart is saved as it is shown', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const yaml = (): string => readFileSync(path.join(projectDir, 'shopfloor.yaml'), 'utf8')
    /** The saved connections as "a>b", by step name. */
    const links = (): string[] => {
      const { nodes, edges } = parse(yaml()).pipelines.default
      const name = (id: string): string => nodes.find((n: { id: string }) => n.id === id)?.name
      return edges
        .map((e: { sourceNodeId: string; targetNodeId: string }) => `${name(e.sourceNodeId)}>${name(e.targetNodeId)}`)
        .sort()
    }
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return project.id
    }, projectDir)
    const open = (hash: string): Promise<string> => page.evaluate((h) => (window.location.hash = h), hash)
    const step = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}, `) })
    const addStep = async (kind: string, name: string, beside = false): Promise<void> => {
      await page.getByRole('button', { name: 'Add step' }).click()
      const dialog = page.getByRole('dialog')
      if (beside) await dialog.getByRole('radio', { name: /same time|beside/i }).check()
      await dialog.getByRole('button', { name: kind }).click()
      await page.getByLabel('Name', { exact: true }).fill(name)
      await expect(step(name)).toBeVisible()
    }

    const typeModel = async (model: string): Promise<void> => {
      await page.getByRole('combobox', { name: 'Model' }).click()
      await page.getByRole('option', { name: 'Type another…' }).click()
      await page.getByLabel('Model name').fill(model)
    }

    await open(`#/projects/${id}/pipeline`)
    await step('generate').click()
    await typeModel('ollama/first')
    await expect.poll(yaml).toContain('ollama/first')

    // A library item gets a copy in the project when a step uses it.
    await page.evaluate(() =>
      window.shopfloor.library.createItem({ kind: 'skill', name: 'Accessibility', content: 'Label every control.' })
    )
    await step('generate').click()
    await step('generate').click()
    await page.getByRole('checkbox', { name: 'Accessibility' }).check()
    await expect.poll(yaml).toContain('name: Accessibility')
    const copies = await page.evaluate((dir) => window.shopfloor.library.listLocalCopies(dir, 'skill'), projectDir)
    expect(copies.map((c) => c.name)).toEqual(['Accessibility'])

    // A rule is written as a sentence. What will be checked shows before it is saved, and can be changed.
    const rules = page.getByRole('region', { name: 'Rules' })
    const choose = async (field: string, option: string): Promise<void> => {
      await rules.getByRole('combobox', { name: field }).click()
      await page.getByRole('option', { name: option }).click()
    }
    const savedRules = (): Array<Record<string, unknown>> => parse(yaml()).pipelines.default.nodes[0].rules ?? []
    await rules.getByRole('button', { name: 'Add rule' }).click()
    await rules.getByLabel('In your words').fill('Security must be graded A or better')
    await rules.getByLabel('In your words').press('Tab')
    await expect(rules.getByLabel('Graded on')).toHaveValue('security')
    expect(savedRules()).toEqual([])
    await choose('How strict', 'Overridable: I can let it pass')
    await rules.getByRole('button', { name: 'Save rule' }).click()
    await expect.poll(savedRules).toMatchObject([
      { kind: 'fallback', tier: 'overridable', text: 'Security must be graded A or better', condition: { dimension: 'security', threshold: 'A' } }
    ])

    // Leaving the screen and coming back shows the saved rule, and it can be changed and removed.
    await open('#/hub')
    await expect(page.getByRole('button', { name: 'Add step' })).toHaveCount(0)
    await open(`#/projects/${id}/pipeline`)
    await step('generate').click()
    await rules.getByRole('button', { name: /^Change rule/ }).click()
    await choose('If not', 'Go back and try again')
    await choose('Step', 'generate (this step)')
    await rules.getByRole('button', { name: 'Save rule' }).click()
    await expect.poll(savedRules).toMatchObject([{ kind: 'loop', text: 'Security must be graded A or better' }])
    await expect.poll(links).toEqual(['generate>generate', 'generate>verify'])
    await rules.getByRole('button', { name: /^Remove rule/ }).click()
    await expect.poll(savedRules).toEqual([])
    await expect.poll(links).toEqual(['generate>verify'])

    await addStep('Command', 'lint')
    await addStep('Command', 'types', true)
    await expect.poll(links).toEqual(['generate>lint', 'generate>types', 'lint>verify', 'types>verify'])

    await step('types').press('Delete')
    await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await expect.poll(links).toEqual(['generate>lint', 'lint>verify'])

    // Connections are removed and drawn by hand, too.
    await page.getByRole('button', { name: 'Remove the connection from lint to verify' }).press('Enter')
    await expect.poll(links).toEqual(['generate>lint'])
    await page.getByRole('button', { name: 'Output port on lint: any' }).click()
    await page.getByRole('button', { name: 'Input port on verify: any' }).click()
    await expect.poll(links).toEqual(['generate>lint', 'lint>verify'])

    // Opening the builder again used to make its own next save look like someone else's edit.
    await open('#/hub')
    await expect(page.getByRole('button', { name: 'Add step' })).toHaveCount(0)
    await open(`#/projects/${id}/pipeline`)
    await step('generate').click()
    await typeModel('ollama/second')
    await expect.poll(yaml).toContain('ollama/second')
    await page.waitForTimeout(1000)
    await expect(page.getByText('was edited on disk')).toHaveCount(0)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
