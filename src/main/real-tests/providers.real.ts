import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import type { BrowserWindow } from 'electron'

// One run per AI tool with the real tool: does the agent get what an earlier step
// returned, change a file, and pass its answer on? No test uses an account or a
// key: the models of Claude, Codex and Grok Build are stand-ins. Ollama needs
// neither, so its model is real. Run with `pnpm test:real`; docs/RELEASING.md
// says what each tool needs. Tools that aren't set up on this computer are
// skipped, but one named in REAL_TOOLS has to work.

vi.mock('electron', () => ({ app: { getPath: () => ':memory:' } }))
vi.mock('../providers/keychain', () => ({
  saveCredential: () => undefined,
  loadCredential: () => 'sk-test',
  clearCredential: () => undefined
}))

import { getDatabase } from '../db/database'
import { executePipeline } from '../pipeline/runner'
import { providerRegistry } from '../providers/registry'
import type { McpServerDefinition, ShopfloorConfig } from '../../shared/pipeline-types'
import { startFakeClaudeModel } from '../../shared/testing/fake-claude-model'
import { codexConfig, grokConfig, startFakeOpenAiModel } from '../../shared/testing/fake-openai-model'

const WORD = `marmot${Math.floor(Math.random() * 10_000)}`

const MODELS: Record<string, string> = {
  claude: 'anthropic/claude-haiku-5-5',
  codex: 'codex',
  grok: 'grok',
  ollama: process.env['REAL_OLLAMA_MODEL'] ?? 'ollama/qwen3:4b'
}

/**
 * Puts a stand-in behind the tool that asks it to write WORD to word.txt, or
 * first to call the tool server for it, and
 * keeps the person's own settings, sign-in and keys out. Returns what it was sent.
 */
async function standIn(tool: string, home: string, usesServer: boolean): Promise<{ requests: string[]; stop: () => Promise<void> }> {
  for (const name of Object.keys(process.env)) {
    if (/^(CLAUDE|ANTHROPIC|CODEX|OPENAI|GROK|XAI)/.test(name)) vi.stubEnv(name, undefined)
  }
  if (tool === 'claude') {
    const model = await startFakeClaudeModel()
    if (usesServer) model.answers.push({ type: 'tool_use', name: 'mcp__words__secret_word', input: {} })
    model.answers.push({ type: 'tool_use', name: 'Write', input: { file_path: 'word.txt', content: WORD } })
    vi.stubEnv('ANTHROPIC_BASE_URL', model.url)
    vi.stubEnv('CLAUDE_CONFIG_DIR', home)
    vi.stubEnv('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', '1')
    return model
  }
  const model = await startFakeOpenAiModel()
  if (usesServer) {
    const call = tool === 'codex' ? { namespace: 'mcp__words', name: 'secret_word' } : { name: 'words__secret_word' }
    model.answers.push({ ...call, args: {} })
  }
  if (tool === 'codex') {
    model.answers.push({ name: 'exec_command', args: { cmd: `echo ${WORD} > word.txt` } })
    writeFileSync(join(home, 'config.toml'), codexConfig(model.url))
    vi.stubEnv('CODEX_HOME', home)
  } else {
    model.answers.push({ name: 'write', args: { file_path: 'word.txt', content: WORD } })
    writeFileSync(join(home, 'config.toml'), grokConfig(model.url))
    vi.stubEnv('GROK_HOME', home)
  }
  return model
}

// E.g. REAL_TOOLS=ollama,codex
const required = process.env['REAL_TOOLS']?.split(',')
const isSetUp = (tool: string): Promise<boolean> =>
  providerRegistry.get(MODELS[tool].split('/')[0])?.ping?.() ?? Promise.resolve(false)

const COPY_INPUT = "require('fs').copyFileSync(process.env.SHOPFLOOR_INPUT_ITEMS_PATH, 'received.json')"

const SERVER: McpServerDefinition = { command: 'node', args: [resolve('src/shared/testing/tool-server.cjs'), WORD] }

const configFor = (model: string, usesServer: boolean): ShopfloorConfig => ({
  version: 1,
  project: { name: 'real', max_worktrees: 1, output: { mode: 'local' } },
  pipelines: { default: { steps: [
        { type: 'run-shell', name: 'choose', command: usesServer ? 'echo Ask for the secret word' : `echo The word is ${WORD}` },
        { type: 'invoke-model', name: 'agent', model, ...(usesServer ? { mcp_servers: ['words'] } : {}) },
        // Shows that the agent's answer reaches the next step.
        { type: 'run-shell', name: 'receive', command: `node -e "${COPY_INPUT}"` }
      ] } },
  ...(usesServer ? { mcp_servers: { words: SERVER } } : {}),
  environment: { ports: [] },
  improvement_loop: { dimensions: [], triggers: { manual: true } }
})

afterEach(() => vi.unstubAllEnvs())

const TASKS = [
  {
    title: 'changes a file',
    usesServer: false,
    task: 'An earlier step chose a secret word, which is in your input.'
  },
  {
    title: 'calls a tool server',
    usesServer: true,
    task: 'The tool secret_word tells the secret word. Call it first.'
  }
]

describe.each(TASKS)('a real run that $title', ({ usesServer, task }) => {
  it.for(required ?? Object.keys(MODELS))('with %s', async (tool, { skip }) => {
    const model = MODELS[tool]
    if (model == null) throw new Error(`"${tool}" in REAL_TOOLS is not one of: ${Object.keys(MODELS).join(', ')}`)
    if (required == null && !(await isSetUp(tool))) return skip()

    const project = mkdtempSync(join(tmpdir(), 'shopfloor-real-'))
    const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'shopfloor-home-')))
    const mocked = tool === 'ollama' ? undefined : await standIn(tool, home, usesServer)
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
      ).run('Write down the secret word', `${task} Create a file named word.txt in the project folder, with the secret word as its only content. Then say in one sentence what you did.`)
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
        config: configFor(model, usesServer),
        pipelineName: 'default'
      })

      const run = db.prepare(`SELECT status, error, no_changes, branch_name FROM runs WHERE id = 'real-run'`).get() as {
        branch_name: string | null
      }
      expect(run, transcript.join('\n')).toMatchObject({ status: 'success', error: null, no_changes: 0 })
      // The stand-in knows the word anyway, so look at what it was sent.
      if (mocked != null) expect(mocked.requests.join('\n')).toContain(`The word is ${WORD}`)
      // A small model can change the capitals, but it can't guess the word.
      expect(git('show', `${run.branch_name}:word.txt`).toLowerCase()).toContain(WORD.toLowerCase())
      const received = JSON.parse(git('show', `${run.branch_name}:received.json`)) as { in: Array<{ value: string }> }
      expect(received.in[0].value.trim()).not.toBe('')
    } finally {
      db.close()
      await mocked?.stop()
      for (const folder of [project, home]) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    }
  })
})
