import { expect, test, _electron as electron } from '@playwright/test'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { startFakeClaudeModel } from '../src/shared/testing/fake-claude-model'
import { createTempUserData } from './fixtures/user-data'

// The app once took only an API key for a set-up Claude: the connection test
// passed with a subscription, while everything else stayed off.
test('a Claude subscription counts as set up everywhere', async () => {
  const home = mkdtempSync(path.join(tmpdir(), 'shopfloor-home-'))
  const userData = createTempUserData()
  const model = await startFakeClaudeModel()
  const app = await electron.launch({
    args: [path.join(process.cwd(), 'out/main/index.js'), userData.arg],
    env: {
      ...process.env,
      SHOPFLOOR_E2E: '1',
      HOME: home,
      USERPROFILE: home,
      CLAUDE_CONFIG_DIR: path.join(home, 'claude'),
      ANTHROPIC_BASE_URL: model.url,
      ANTHROPIC_API_KEY: 'a key the person does not want to use',
      CLAUDE_CODE_OAUTH_TOKEN: 'signed-in'
    }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => (window.location.hash = '#/settings'))
    await page.getByRole('button', { name: 'Claude', exact: true }).click()
    await page.getByRole('button', { name: 'Claude Subscription' }).click()
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(page.getByText('Connected')).toHaveCount(2) // The badge at the top and the test's own result.
    expect(new Set(model.credentials)).toEqual(new Set(['Bearer signed-in']))

    const offered = await page.evaluate(() => window.shopfloor.providers.listEvaluationModels())
    expect(offered.map((provider) => provider.id)).toContain('anthropic')
  } finally {
    await app.close()
    await model.stop()
    userData.cleanup()
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
})
