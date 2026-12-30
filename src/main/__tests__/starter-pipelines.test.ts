import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pipelineProblems } from '@shared/pipeline-graph'
import type { StarterPipeline } from '@shared/starter-pipelines'
import { newProjectYaml } from '../projects/project-creation'
import { findTestCommand, readProjectFacts } from '../projects/project-facts'
import { commitSetup, startRepository } from '../projects/project-git'
import { parseShopfloorYaml } from '../yaml/parser'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-setup-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

const write = (file: string, text: string): void => writeFileSync(join(dir, file), text)
const git = (...args: string[]): string => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
const yaml = (pipeline?: StarterPipeline): string => newProjectYaml({ name: 'shop', maxWorktrees: 1, outputMode: 'local', pipeline })

describe('starter pipelines', () => {
  it.each<StarterPipeline>([
    { kind: 'write-and-test', model: 'ollama/qwen3', testCommand: 'npm test' },
    { kind: 'write-and-review', model: 'anthropic/claude-sonnet-5-5' }
  ])('can run as they are: $kind', (starter) => {
    const { config, errors } = parseShopfloorYaml(yaml(starter))
    expect(errors).toEqual([])
    const pipeline = config?.pipelines.default
    expect(pipeline?.steps.length).toBeGreaterThan(1)
    expect(pipelineProblems(pipeline ?? { steps: [] }, ['default']).size).toBe(0)
  })

  it('goes back to writing while the tests fail, a limited number of times', () => {
    const { config } = parseShopfloorYaml(yaml({ kind: 'write-and-test', model: 'ollama/qwen3', testCommand: 'npm test' }))
    const { nodes = [], edges = [] } = config?.pipelines.default ?? {}
    const rule = nodes[1].rules[0]
    expect(rule).toMatchObject({ kind: 'loop', maxIterations: 3, condition: { source: 'check' } })
    expect(edges.find((e) => e.id === rule.loopBackEdgeId)).toMatchObject({ sourceNodeId: nodes[1].id, targetNodeId: nodes[0].id })
  })

  it('leaves an empty pipeline easy to fill in by hand', () => {
    expect(yaml({ kind: 'empty' })).toContain('pipelines:\n  default:\n    steps: []\n')
  })
})

describe('findTestCommand', () => {
  it('finds the command that the project uses', () => {
    expect(findTestCommand(dir)).toBeNull()
    write('package.json', JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }))
    expect(findTestCommand(dir)).toBeNull()
    write('package.json', JSON.stringify({ scripts: { test: 'vitest' } }))
    expect(findTestCommand(dir)).toBe('npm test')
    write('pnpm-lock.yaml', '')
    expect(findTestCommand(dir)).toBe('pnpm test')
  })

  it('knows other languages, and survives a broken package.json', () => {
    write('package.json', '{')
    write('go.mod', 'module shop')
    expect(findTestCommand(dir)).toBe('go test ./...')
  })
})

describe('readProjectFacts', () => {
  it('protects a project that already has pipelines', async () => {
    expect(await readProjectFacts(dir)).toEqual({ hasPipelines: false, testCommand: null, hasRemote: false })
    write('shopfloor.yaml', yaml({ kind: 'empty' }))
    expect((await readProjectFacts(dir)).hasPipelines).toBe(false)
    write('shopfloor.yaml', yaml({ kind: 'write-and-review', model: 'ollama/qwen3' }))
    expect((await readProjectFacts(dir)).hasPipelines).toBe(true)
    // Someone's work may be in there.
    write('shopfloor.yaml', 'pipelines: [')
    expect((await readProjectFacts(dir)).hasPipelines).toBe(true)
  })
})

describe('startRepository', () => {
  it('makes a repository that runs can start from, holding only the setup files', async () => {
    write('shopfloor.yaml', yaml())
    write('mine.txt', 'not committed for me')
    await startRepository(dir)
    expect(git('ls-files').split('\n')).toEqual(['.gitignore', 'shopfloor.yaml'])
    expect(git('worktree', 'add', '-q', join(dir, '.shopfloor', 'worktrees', 'one'), '-b', 'one')).toBe('')
    expect(git('status', '--porcelain')).toBe('?? mine.txt')

    await commitSetup(dir, 'Nothing new')
    expect(git('rev-list', '--count', 'HEAD')).toBe('1')
  })
})
