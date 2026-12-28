import { describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { BrowserWindow } from 'electron'

// One run per AI tool with the real tool and a real model: does the agent get what
// an earlier step returned, change a file, and pass its answer on? Run with `pnpm test:real` before a release;
// docs/RELEASING.md says what each one needs. Tools that aren't set up on this
// computer are skipped, but one named in REAL_TOOLS has to work.

vi.mock('electron', () => ({ app: { getPath: () => ':memory:' } }))
// Keys come from the environment here, and not from the app's own store.
vi.mock('../providers/keychain', () => ({
  saveCredential: () => undefined,
  loadCredential: () => null,
  clearCredential: () => undefined
}))

import { getDatabase } from '../db/database'
import { executePipeline } from '../pipeline/runner'
import { providerRegistry } from '../providers/registry'
import type { ShopfloorConfig } from '../../shared/pipeline-types'

const MODELS: Record<string, string> = {
  claude: process.env['REAL_CLAUDE_MODEL'] ?? 'anthropic/claude-haiku-5-5',
  codex: process.env['REAL_CODEX_MODEL'] ?? 'codex',
  grok: process.env['REAL_GROK_MODEL'] ?? 'grok',
  ollama: process.env['REAL_OLLAMA_MODEL'] ?? 'ollama/qwen3:4b'
}

// E.g. REAL_TOOLS=ollama,codex
const required = process.env['REAL_TOOLS']?.split(',')
const isSetUp = (tool: string): Promise<boolean> =>
  providerRegistry.get(MODELS[tool].split('/')[0])?.ping?.() ?? Promise.resolve(false)

const WORD = `marmot${Math.floor(Math.random() * 10_000)}`
const COPY_INPUT = "require('fs').copyFileSync(process.env.SHOPFLOOR_INPUT_ITEMS_PATH, 'received.json')"

const configFor = (model: string): ShopfloorConfig => ({
  version: 1,
  project: { name: 'real', max_worktrees: 1, output: { mode: 'local' } },
  pipelines: { default: { steps: [
        { type: 'run-shell', name: 'choose', command: `echo The secret word is ${WORD}` },
        { type: 'invoke-model', name: 'agent', model },
        // Shows that the agent's answer reaches the next step.
        { type: 'run-shell', name: 'receive', command: `node -e "${COPY_INPUT}"` }
      ] } },
  gates: {},
  environment: { ports: [] },
  improvement_loop: { dimensions: [], triggers: { manual: true } }
})

describe('a real run', () => {
  it.for(required ?? Object.keys(MODELS))('with %s changes a file', async (tool, { skip }) => {
    const model = MODELS[tool]
    if (model == null) throw new Error(`"${tool}" in REAL_TOOLS is not one of: ${Object.keys(MODELS).join(', ')}`)
    if (required == null && !(await isSetUp(tool))) return skip()

    const project = mkdtempSync(join(tmpdir(), 'shopfloor-real-'))
    const git = (...args: string[]): string => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' })
    const db = getDatabase(':memory:')
    try {
      git('init', '-q', '-b', 'main')
      git('config', 'user.name', 'Shopfloor test')
      git('config', 'user.email', 'test@shopfloor.test')
      writeFileSync(join(project, 'readme.txt'), 'A test project.\n')
      git('add', '-A')
      git('commit', '-q', '-m', 'start')

      db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'P', ?, 0, 0)`).run(project)
      db.prepare(
        `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES ('t', 'p', ?, ?, 'pending', 0, 0)`
      ).run('Write down the secret word', 'An earlier step chose a secret word, which is in your input. Create a file named word.txt in the project folder, with the secret word as its only content. Then say in one sentence what you did.')
      db.prepare(`INSERT INTO runs (id, task_id, status) VALUES ('real-run', 't', 'queued')`).run()

      const transcript: string[] = []
      const send = (_channel: string, message: { type?: string; content?: string }): void => {
        if (message.content != null) transcript.push(`${message.type}: ${message.content}`)
      }
      await executePipeline({
        db,
        globalDb: db,
        win: { webContents: { send } } as unknown as BrowserWindow,
        projectId: 'p',
        projectPath: project,
        taskId: 't',
        runId: 'real-run',
        config: configFor(model),
        pipelineName: 'default'
      })

      const run = db.prepare(`SELECT status, error, no_changes, branch_name FROM runs WHERE id = 'real-run'`).get() as {
        branch_name: string | null
      }
      expect(run, transcript.join('\n')).toMatchObject({ status: 'success', error: null, no_changes: 0 })
      expect(git('show', `${run.branch_name}:word.txt`)).toContain(WORD)
      const received = JSON.parse(git('show', `${run.branch_name}:received.json`)) as { in: Array<{ value: string }> }
      expect(received.in[0].value.trim()).not.toBe('')
    } finally {
      db.close()
      rmSync(project, { recursive: true, force: true, maxRetries: 5 })
    }
  })
})
