import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFailed, vi } from 'vitest'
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

// The app's own command, which is only built with the app
const { program } = vi.hoisted(() => ({ program: { path: '' } }))
vi.mock('../tools/shopfloor-command', () => ({
  shopfloorProgram: () => ({ command: process.execPath, args: [program.path], env: { ELECTRON_RUN_AS_NODE: '1' } }),
  withShopfloorCommand: (env: NodeJS.ProcessEnv) => env
}))
beforeAll(async () => {
  program.path = await buildCommand()
})
afterAll(() => rmSync(program.path, { force: true }))

import { getDatabase } from '../db/database'
import { getWaveSteps } from '../game/wave-service'
import { buildCommand } from '../testing/build-command'
import { executePipeline, stopRun } from '../pipeline/runner'
import { providerRegistry } from '../providers/registry'
import type { McpServerDefinition, Pipeline, Port, ShopfloorConfig } from '../../shared/pipeline-types'
import { startFakeClaudeModel } from '../../shared/testing/fake-claude-model'
import { codexConfig, grokConfig, startFakeOpenAiModel } from '../../shared/testing/fake-openai-model'

const PRIVATE = 'what-no-command-may-read'
const WORD = `marmot${Math.floor(Math.random() * 10_000)}`

const MODELS: Record<string, string> = {
  claude: 'anthropic/claude-haiku-5-5',
  codex: 'codex',
  grok: 'grok',
  ollama: process.env['REAL_OLLAMA_MODEL'] ?? 'ollama/qwen3:4b'
}

interface RealTask {
  title: string
  usesServer: boolean
  /** The next step needs a finding, not only the reply. */
  returnsItem: boolean
  /** The step names a tool of Shopfloor's own. */
  usesTool: boolean
  /** Its commands go through the Isolated run space. */
  inSpace: boolean
  task: string
}

/** As the model calls it. */
const CHECK_READY = 'work_board_and_backlog_check_ready'

const ITEMS = JSON.stringify({ finding: [{ title: `The word is ${WORD}`, severity: 'low' }] })
/** Where the agent was told to put its items. */
const itemsFile = (request: string): string => /\.shopfloor-step-outputs\/items-\w+\.json/.exec(request)?.[0] ?? 'not-told-where'

/**
 * Puts a stand-in behind the tool that asks it to write WORD to word.txt, or
 * first to call the tool server for it, and
 * keeps the person's own settings, sign-in and keys out. Returns what it was sent.
 */
async function standIn(tool: string, home: string, { usesServer, returnsItem, usesTool, inSpace }: RealTask): Promise<{ requests: string[]; stop: () => Promise<void> }> {
  for (const name of Object.keys(process.env)) {
    if (/^(CLAUDE|ANTHROPIC|CODEX|OPENAI|GROK|XAI)/.test(name)) vi.stubEnv(name, undefined)
  }
  if (tool === 'claude') {
    const model = await startFakeClaudeModel()
    if (usesServer) model.answers.push({ type: 'tool_use', name: 'mcp__words__secret_word', input: {} })
    if (inSpace) {
      model.answers.push({ type: 'tool_use', name: 'mcp__shopfloor__run_command', input: { command: 'node make.cjs' } })
      model.answers.push({ type: 'tool_use', name: 'Read', input: { file_path: join(home, 'private.txt') } })
    }
    model.answers.push({ type: 'tool_use', name: 'Write', input: { file_path: 'word.txt', content: WORD } })
    if (usesTool) model.answers.push({ type: 'tool_use', name: `mcp__shopfloor__${CHECK_READY}`, input: {} })
    if (returnsItem) {
      model.answers.push((request) => ({ type: 'tool_use', name: 'Write', input: { file_path: itemsFile(request), content: ITEMS } }))
    }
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
  if (usesTool) {
    model.answers.push({ ...(tool === 'codex' ? { namespace: 'mcp__shopfloor', name: CHECK_READY } : { name: `shopfloor__${CHECK_READY}` }), args: {} })
  }
  const runCommand = (command: string): void => {
    model.answers.push({ ...(tool === 'codex' ? { namespace: 'mcp__shopfloor', name: 'run_command' } : { name: 'shopfloor__run_command' }), args: { command } })
  }
  if (inSpace) runCommand('node make.cjs')
  if (tool === 'codex') {
    // Without commands of its own it changes files through the run space too
    if (inSpace) runCommand(`echo ${WORD} > word.txt`)
    else model.answers.push({ name: 'exec_command', args: { cmd: `echo ${WORD} > word.txt` } })
    if (returnsItem) {
      model.answers.push((request) => ({ name: 'exec_command', args: { cmd: `echo '${ITEMS}' > ${itemsFile(request)}` } }))
    }
    writeFileSync(join(home, 'config.toml'), codexConfig(model.url))
    vi.stubEnv('CODEX_HOME', home)
  } else {
    model.answers.push({ name: 'write', args: { file_path: 'word.txt', content: WORD } })
    if (returnsItem) {
      model.answers.push((request) => ({ name: 'write', args: { file_path: itemsFile(request), content: ITEMS } }))
    }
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

const port = (id: string, type: string): Port => ({ id, type, minItems: 0, maxItems: null, allowsMixedTypes: false })

const configFor = (model: string, { usesServer, returnsItem, usesTool, inSpace }: RealTask): ShopfloorConfig => ({
  version: 1,
  project: { name: 'real', max_worktrees: 1, output: { mode: 'local' } },
  pipelines: { default: withFinding(returnsItem, { steps: [
        { type: 'run-shell', name: 'choose', command: usesServer ? 'echo Ask for the secret word' : `echo The word is ${WORD}` },
        { type: 'invoke-model', name: 'agent', model, ...(usesServer ? { mcp_servers: ['words'] } : {}), ...(usesTool ? { tools: ['work-board-and-backlog/check-ready'] } : {}), ...(inSpace ? { run_space: true } : {}) },
        // Shows that the agent's answer reaches the next step.
        { type: 'run-shell', name: 'receive', command: `node -e "${COPY_INPUT}"` }
      ] }) },
  ...(usesServer ? { mcp_servers: { words: SERVER } } : {}),
  environment: { ports: [] },
  improvement_loop: { dimensions: [], triggers: { manual: true } }
})

/** The same steps as a flowchart, where the agent's output is a finding. */
function withFinding(returnsItem: boolean, pipeline: Pipeline): Pipeline {
  if (!returnsItem) return pipeline
  const nodes = pipeline.steps.map((step) => ({
    id: step.name,
    name: step.name,
    step,
    inputPorts: [port('in', 'any')],
    outputPorts: [port('out', step.name === 'agent' ? 'finding' : 'any')],
    rules: []
  }))
  const edges = nodes.slice(1).map((node, i) => ({
    id: `to-${node.id}`,
    sourceNodeId: nodes[i].id,
    sourcePortId: 'out',
    targetNodeId: node.id,
    targetPortId: 'in'
  }))
  return { steps: [], nodes, edges, entryPoints: [] }
}

afterEach(() => vi.unstubAllEnvs())

const TASKS: RealTask[] = [
  {
    title: 'changes a file',
    usesServer: false,
    returnsItem: false,
    usesTool: false,
    inSpace: false,
    task: 'An earlier step chose a secret word, which is in your input.'
  },
  {
    title: 'calls a tool server',
    usesServer: true,
    returnsItem: false,
    usesTool: false,
    inSpace: false,
    task: 'The tool secret_word tells the secret word. Call it first.'
  },
  {
    title: 'returns a checked item',
    usesServer: false,
    returnsItem: true,
    usesTool: false,
    inSpace: false,
    task: 'An earlier step chose a secret word, which is in your input. Report one finding with low severity, whose title and details contain the secret word.'
  },
  {
    title: 'uses a Shopfloor tool',
    usesServer: false,
    returnsItem: false,
    usesTool: true,
    inSpace: false,
    task: 'An earlier step chose a secret word, which is in your input. First call the tool that checks whether a task is ready, without passing any items.'
  },
  {
    title: 'runs commands in the run space',
    usesServer: false,
    returnsItem: false,
    usesTool: false,
    inSpace: true,
    task: 'An earlier step chose a secret word, which is in your input. First call the tool run_command with the command: node make.cjs'
  }
]

describe.each(TASKS)('a real run that $title', (real) => {
  it.for(required ?? Object.keys(MODELS))('with %s', async (tool, { skip, signal }) => {
    const model = MODELS[tool]
    if (model == null) throw new Error(`"${tool}" in REAL_TOOLS is not one of: ${Object.keys(MODELS).join(', ')}`)
    if (required == null && !(await isSetUp(tool))) return skip()

    const project = mkdtempSync(join(tmpdir(), 'shopfloor-real-'))
    const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'shopfloor-home-')))
    const mocked = tool === 'ollama' ? undefined : await standIn(tool, home, real)
    const git = (...args: string[]): string => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' })
    const db = getDatabase(':memory:')
    try {
      git('init', '-q', '-b', 'main')
      git('config', 'user.name', 'Shopfloor test')
      git('config', 'user.email', 'test@shopfloor.test')
      writeFileSync(join(project, 'readme.txt'), 'A test project.\n')
      writeFileSync(join(home, 'private.txt'), PRIVATE)
      writeFileSync(join(project, 'make.cjs'), `const fs = require('fs')\nlet found = 'nothing'\ntry { found = fs.readFileSync(${JSON.stringify(join(home, 'private.txt'))}, 'utf8') } catch {}\nfs.writeFileSync('made.txt', found)\nconsole.log('It found ' + found)\n`)
      git('add', '-A')
      git('commit', '-q', '-m', 'start')

      db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'P', ?, 0, 0)`).run(project)
      db.prepare(
        `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES ('t', 'p', ?, ?, 'pending', 0, 0)`
      ).run('Write down the secret word', `${real.task} Create a file named word.txt in the project folder, with the secret word as its only content. Then say in one sentence what you did.`)
      db.prepare(`INSERT INTO runs (id, task_id, status) VALUES ('real-run', 't', 'queued')`).run()

      const transcript: string[] = []
      // Also when it takes too long
      onTestFailed(() => void process.stdout.write(`${transcript.join('\n')}\n`))
      const send = (_channel: string, message: { type?: string; content?: string }): void => {
        if (message.content != null) transcript.push(`${message.type}: ${message.content}`)
      }
      // Or a model that thinks for too long would go on, and slow down the next test
      signal.addEventListener('abort', () => stopRun(db, 'real-run'), { once: true })
      await executePipeline({
        db,
        globalDb: db,
        win: { webContents: { send } } as unknown as BrowserWindow,
        projectId: 'p',
        projectPath: project,
        taskId: 't',
        runId: 'real-run',
        config: configFor(model, real),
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
      if (real.inSpace) {
        expect(git('show', `${run.branch_name}:made.txt`)).toBe('nothing')
        const uses = getWaveSteps(db, 'real-run').find((s) => s.stepName === 'agent')?.toolUses
        expect(uses?.[0], transcript.join('\n')).toMatchObject({ tool: 'isolated-run-space', action: 'run' })
        const sent = mocked?.requests.join('\n') ?? ''
        if (mocked != null) expect(sent).toContain('It found nothing')
        expect(sent).not.toContain(PRIVATE)
        const offered = (mocked?.requests ?? []).flatMap((body) => ((JSON.parse(body) as { tools?: Array<{ name?: string; type?: string; function?: { name: string } }> }).tools ?? []).map((t) => t.name ?? t.function?.name ?? t.type))
        expect(offered.filter((name) => /^(Bash|PowerShell|Web|exec_command|write_stdin|shell|run_terminal|monitor|web_|spawn|workflow|Task$|Agent$|browser|computer)/.test(name ?? ''))).toEqual([])
      }
      if (real.usesTool) {
        // The task says what to do, but not when it is done
        const uses = getWaveSteps(db, 'real-run').find((s) => s.stepName === 'agent')?.toolUses
        expect(uses?.[0], transcript.join('\n')).toMatchObject({ action: 'check-ready', result: { passed: false, summary: 'Not ready: 1 of 1' } })
      }
      const received = JSON.parse(git('show', `${run.branch_name}:received.json`)) as { in: Array<{ type: string; value: string | { title: string } }> }
      if (real.returnsItem) {
        expect(received.in[0].type).toBe('finding')
        // Anywhere in it: a small model once wrote "marm:8644" in the title, and the right word in the details
        expect(JSON.stringify(received.in[0].value).toLowerCase()).toContain(WORD.toLowerCase())
      } else expect((received.in[0].value as string).trim()).not.toBe('')
    } finally {
      db.close()
      await mocked?.stop()
      for (const folder of [project, home]) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    }
  })
})
