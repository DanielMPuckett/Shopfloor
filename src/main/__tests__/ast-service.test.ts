import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { AstService, type AstEvent } from '../yaml/ast-service'
import type { PipelineAST, PipelineData } from '@shared/pipeline-types'
import { replaceStep } from '@shared/pipeline-graph'
import { parseRunSpace } from '@shared/run-space'
import { defined } from '../../shared/testing/defined'

const SAMPLE_YAML = `# Project config
version: 1

project:
  name: Test Project
  max_worktrees: 3
  output:
    mode: branch

pipelines:
  default:
    steps:
      - type: invoke-model
        name: implement
        model: anthropic/claude-sonnet-5-5
      - type: run-tests  # run after implementation
        name: verify
`

function makeTmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'shopfloor-ast-test-'))
}

describe('AstService', () => {
  let tmpDir: string
  let svc: AstService | null = null

  beforeEach(() => {
    tmpDir = makeTmpDir()
    svc = null
  })

  afterEach(async () => {
    if (svc != null) {
      await svc.destroy()
      svc = null
    }
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 })
  })

  it('deletes a pipeline that was added since the file was read', () => {
    const file = join(tmpDir, 'shopfloor.yaml')
    writeFileSync(file, SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()
    svc.update({ ...ast, pipelines: { ...ast.pipelines, practice: { steps: [{ type: 'run-tests', name: 'verify' }] } } })
    svc.flush()
    expect(readFileSync(file, 'utf8')).toContain('practice:')
    svc.update(ast)
    svc.flush()
    expect(readFileSync(file, 'utf8')).not.toContain('practice:')
    expect(readFileSync(file, 'utf8')).toContain('default:')
  })

  it('loads an existing shopfloor.yaml and returns PipelineAST', () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()

    expect(ast.projectName).toBe('Test Project')
    expect(Object.keys(ast.pipelines)).toContain('default')
    expect(ast.pipelines['default']?.steps).toHaveLength(2)
    expect(ast.pipelines['default']?.steps[0]).toMatchObject({
      type: 'invoke-model',
      name: 'implement',
      model: 'anthropic/claude-sonnet-5-5'
    })
  })

  it('round-trips without destroying comments', async () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()

    const updated = {
      ...ast,
      pipelines: {
        default: {
          steps: [
            { type: 'invoke-model' as const, name: 'implement-changed', model: 'anthropic/claude-sonnet-5-5' },
            { type: 'run-tests' as const, name: 'verify' }
          ]
        }
      }
    }
    svc.update(updated)
    // destroy() flushes the pending debounced write
    await svc.destroy()
    svc = null

    const written = readFileSync(join(tmpDir, 'shopfloor.yaml'), 'utf8')
    expect(written).toContain('# Project config')
    expect(written).toContain('implement-changed')
  })

  it('keeps the limits of the run space, which only a person changes', async () => {
    const limits = 'run_space:\n  network: [ example.com ] # for the tests\n'
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML + limits, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    svc.update({ ...svc.load(), pipelines: { default: { steps: [{ type: 'run-tests' as const, name: 'changed' }] } } })
    await svc.destroy()
    svc = null
    const written = readFileSync(join(tmpDir, 'shopfloor.yaml'), 'utf8')
    expect(written).toContain('name: changed')
    expect(written).toContain(limits)
  })

  it('extracts the top-level mcp_servers dict for the tool-attachment picker', () => {
    const yamlWithServers = `${SAMPLE_YAML}
mcp_servers:
  playwright:
    command: npx
    args: ['-y', '@playwright/mcp']
`
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), yamlWithServers, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()

    expect(ast.mcpServers).toEqual({ playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } })
  })

  it('omits mcpServers when shopfloor.yaml has no mcp_servers dict', () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()

    expect(ast.mcpServers).toBeUndefined()
  })

  it('saves and removes a tool server at once, together with a change that was still waiting', () => {
    const file = join(tmpDir, 'shopfloor.yaml')
    const read = (): string => readFileSync(file, 'utf8')
    writeFileSync(file, SAMPLE_YAML, 'utf8')
    const events: AstEvent[] = []
    svc = new AstService(tmpDir, (event) => events.push(event))
    const ast = svc.load()
    svc.update({ ...ast, pipelines: { default: { steps: [{ type: 'run-tests', name: 'renamed' }] } } })

    expect(svc.setToolServer('web', { command: 'npx', args: ['web'] })).toEqual({ web: { command: 'npx', args: ['web'] } })
    expect(read()).toContain('# Project config')
    expect(read()).toContain('name: renamed')
    expect(read()).toMatch(/mcp_servers:\n {2}web:\n {4}command: npx/)
    expect(svc.setToolServer('web', null)).toEqual({})
    expect(read()).not.toContain('mcp_servers')
    expect(read()).toContain('name: renamed')
    // The page may have a newer edit by now, which these pipelines would undo.
    expect(events).toEqual([])

    writeFileSync(join(tmpDir, 'shopfloor.yaml'), read().replace('renamed', 'elsewhere'), 'utf8')
    svc.setToolServer('web', { command: 'npx' })
    expect(events[0]).toMatchObject({ type: 'updated', ast: { mcpServers: { web: { command: 'npx' } } } })
    expect(read()).toContain('name: elsewhere')
  })

  it('saves the limits of the run space, and leaves the rest of the file as it was', () => {
    const file = join(tmpDir, 'shopfloor.yaml')
    const read = (): string => readFileSync(file, 'utf8')
    writeFileSync(file, SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    svc.load()
    svc.setRunSpace(parseRunSpace({}))
    expect(read()).not.toContain('run_space')
    svc.setRunSpace(parseRunSpace({ network: ['example.com'], minutes: 5 }))
    expect(read()).toMatch(/run_space:\n {2}network: \[ ?example\.com ?\]\n {2}minutes: 5\n/)
    expect(read()).toContain('# Project config')
    writeFileSync(file, read().replace('minutes: 5', 'minutes: 5 # enough'), 'utf8')
    svc.setRunSpace(parseRunSpace({ minutes: 5 }))
    expect(read()).toMatch(/network: \[\]\n {2}minutes: 5 # enough/)
  })

  it('preserves mcp_servers untouched when the pipeline builder saves a step change', async () => {
    const yamlWithServers = `${SAMPLE_YAML}
mcp_servers:
  playwright:
    command: npx
    args: ['-y', '@playwright/mcp']
`
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), yamlWithServers, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()

    svc.update({
      ...ast,
      pipelines: {
        default: {
          steps: [
            { type: 'invoke-model', name: 'implement', model: 'anthropic/claude-sonnet-5-5', mcp_servers: ['playwright'] },
            { type: 'run-tests', name: 'verify' }
          ]
        }
      }
    })
    await svc.destroy()
    svc = null

    const reloaded = new AstService(tmpDir, () => undefined)
    const reloadedAst = reloaded.load()
    await reloaded.destroy()

    expect(reloadedAst.mcpServers).toEqual({ playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } })
    expect(reloadedAst.pipelines['default']?.steps[0]).toMatchObject({ mcp_servers: ['playwright'] })
  })

  it('returns default AST when shopfloor.yaml is missing', () => {
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()

    expect(ast.projectName).toBe('Untitled')
    expect(ast.pipelines['default']?.steps).toHaveLength(0)
  })

  it('fires "updated" event when file changes on disk', async () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')

    let updatedAST: unknown = null
    svc = new AstService(tmpDir, (event) => {
      if (event.type === 'updated') updatedAST = event.ast
    })
    svc.load()

    // Give chokidar time to initialise before writing
    await new Promise((resolve) => setTimeout(resolve, 300))

    const modified = SAMPLE_YAML.replace('Test Project', 'Updated Project')
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), modified, 'utf8')

    await new Promise((resolve) => setTimeout(resolve, 800))

    expect(updatedAST).not.toBeNull()
    expect((updatedAST as Record<string, unknown>)['projectName']).toBe('Updated Project')
  })

  it('auto-migrates an old flat shopfloor.yaml to a graph on load', () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()

    const pipeline = ast.pipelines['default']
    expect(pipeline?.nodes).toHaveLength(2)
    expect(pipeline?.edges).toHaveLength(1)
    expect(pipeline?.entryPoints).toHaveLength(1)
    expect(pipeline?.entryPoints?.[0]).toMatchObject({ kind: 'manual', targetNodeId: pipeline?.nodes?.[0].id })
    expect(pipeline?.edges?.[0]).toMatchObject({
      sourceNodeId: pipeline?.nodes?.[0].id,
      targetNodeId: pipeline?.nodes?.[1].id
    })
    // steps stays populated too, for the pre-existing flat-step builder UI.
    expect(pipeline?.steps).toHaveLength(2)
  })

  it('saving a migrated flat pipeline writes graph-shaped YAML (nodes/edges/entryPoints, no steps)', async () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()

    svc.update(ast)
    await svc.destroy()
    svc = null

    const written = readFileSync(join(tmpDir, 'shopfloor.yaml'), 'utf8')
    expect(written).toContain('nodes:')
    expect(written).toContain('edges:')
    expect(written).toContain('entryPoints:')
    expect(written).not.toMatch(/^\s*steps:/m)
  })

  it('round-trips an in-memory graph edit (added node + edge + rule) with no data loss', async () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()
    const pipeline = ast.pipelines['default']
    if (pipeline?.nodes == null || pipeline.edges == null || pipeline.entryPoints == null) {
      throw new Error('expected migrated graph')
    }

    const newNode = {
      id: 'node-extra',
      name: 'extra',
      step: { type: 'run-shell' as const, name: 'extra', command: 'echo extra' },
      inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
      outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        {
          id: 'rule-1',
          kind: 'loop' as const,
          tier: 'overridable' as const,
          governanceScope: 'both' as const,
          loopBackEdgeId: 'edge-extra',
          maxIterations: 2
        }
      ]
    }
    const lastNode = pipeline.nodes[pipeline.nodes.length - 1]
    const newEdge = {
      id: 'edge-extra',
      sourceNodeId: lastNode.id,
      sourcePortId: 'out',
      targetNodeId: newNode.id,
      targetPortId: 'in'
    }

    svc.update({
      ...ast,
      pipelines: {
        default: {
          steps: pipeline.steps,
          nodes: [...pipeline.nodes, newNode],
          edges: [...pipeline.edges, newEdge],
          entryPoints: pipeline.entryPoints
        }
      }
    })
    await svc.destroy()
    svc = null

    const reloaded = new AstService(tmpDir, () => undefined)
    const reloadedAst = reloaded.load()
    await reloaded.destroy()

    const reloadedPipeline = reloadedAst.pipelines['default']
    expect(reloadedPipeline?.nodes).toHaveLength(3)
    expect(reloadedPipeline?.edges).toHaveLength(2)
    const reloadedExtra = reloadedPipeline?.nodes?.find((n) => n.id === 'node-extra')
    expect(reloadedExtra).toMatchObject({ name: 'extra', step: { type: 'run-shell', name: 'extra', command: 'echo extra' } })
    expect(reloadedExtra?.rules).toEqual([
      {
        id: 'rule-1',
        kind: 'loop',
        tier: 'overridable',
        governanceScope: 'both',
        loopBackEdgeId: 'edge-extra',
        maxIterations: 2
      }
    ])
  })

  it('refuses (throws) an edit that connects two incompatible-type ports', () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()
    const pipeline = ast.pipelines['default']
    if (pipeline?.nodes == null || pipeline.edges == null) throw new Error('expected migrated graph')

    const badNodes = pipeline.nodes.map((n, i) =>
      i === 0 ? { ...n, outputPorts: [{ ...n.outputPorts[0], type: 'text' }] } : n
    )
    const badNodes2 = badNodes.map((n, i) =>
      i === 1 ? { ...n, inputPorts: [{ ...n.inputPorts[0], type: 'image' }] } : n
    )

    expect(() =>
      svc?.update({
        ...ast,
        pipelines: {
          default: { steps: pipeline.steps, nodes: badNodes2, edges: pipeline.edges, entryPoints: pipeline.entryPoints ?? [] }
        }
      })
    ).toThrow()
  })

  it('refuses (throws) saving a loop rule with no iteration limit', () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()
    const pipeline = ast.pipelines['default']
    if (pipeline?.nodes == null) throw new Error('expected migrated graph')

    const badNodes = pipeline.nodes.map((n, i) =>
      i === 0
        ? {
            ...n,
            rules: [
              { id: 'bad-loop', kind: 'loop' as const, tier: 'overridable' as const, governanceScope: 'both' as const }
            ]
          }
        : n
    )

    expect(() =>
      svc?.update({
        ...ast,
        pipelines: {
          default: { steps: pipeline.steps, nodes: badNodes, edges: pipeline.edges ?? [], entryPoints: pipeline.entryPoints ?? [] }
        }
      })
    ).toThrow()
  })

  it('fires "conflict" event when disk changes while there are pending UI changes', async () => {
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), SAMPLE_YAML, 'utf8')

    let conflictPayload: unknown = null
    svc = new AstService(tmpDir, (event) => {
      if (event.type === 'conflict') conflictPayload = event.conflict
    })
    const ast = svc.load()

    // Give chokidar time to initialise
    await new Promise((resolve) => setTimeout(resolve, 300))

    svc.update({
      ...ast,
      pipelines: {
        default: { steps: [{ type: 'invoke-model', name: 'ui-change', model: 'anthropic/claude-sonnet-5-5' }] }
      }
    })

    const modified = SAMPLE_YAML.replace('Test Project', 'Disk Change')
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), modified, 'utf8')

    await new Promise((resolve) => setTimeout(resolve, 800))

    expect(conflictPayload).not.toBeNull()
    const payload = conflictPayload as Record<string, unknown>
    expect((payload['disk'] as Record<string, unknown>)['projectName']).toBe('Disk Change')
  })

  describe('telling its own saves from other edits', () => {
    const settle = (ms = 900): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
    const read = (): string => readFileSync(join(tmpDir, 'shopfloor.yaml'), 'utf8')
    const write = (content: string): void => writeFileSync(join(tmpDir, 'shopfloor.yaml'), content, 'utf8')
    let events: AstEvent[]

    beforeEach(() => {
      write(SAMPLE_YAML)
      events = []
      svc = new AstService(tmpDir, (event) => events.push(event))
    })

    function withModel(ast: PipelineAST, model: string): PipelineAST {
      const step = { ...defined(ast.pipelines['default']).steps[0], model }
      return { ...ast, pipelines: { default: replaceStep(ast.pipelines['default'], 'node-0', step) } }
    }

    it('reports nothing for its own saves, also after the builder was opened again', async () => {
      const service = defined(svc)
      service.load()
      const ast = service.load()
      await settle(300)
      service.update(withModel(ast, 'ollama/first'))
      await settle()
      service.update(withModel(ast, 'ollama/second'))
      await settle()

      expect(read()).toContain('ollama/second')
      expect(events).toEqual([])
    })

    it('saves edited text, and tells the screen about it', async () => {
      const service = defined(svc)
      service.load()
      const before = service.getSource()
      const after = before.replace('Test Project', 'Typed Name')
      expect(service.saveSource(before, after)).toEqual({ ok: true })
      expect(read()).toContain('Typed Name')
      expect(events.map((e) => e.type)).toEqual(['updated'])
      await settle()
      expect(events).toHaveLength(1)
    })

    it('refuses text that is broken, or written over a version that has changed since', () => {
      const service = defined(svc)
      service.load()
      const before = service.getSource()
      expect(service.saveSource(before, 'pipelines: [oops')).toMatchObject({ ok: false })
      expect(read()).toBe(SAMPLE_YAML)

      write(SAMPLE_YAML.replace('Test Project', 'Disk Change'))
      expect(service.saveSource(before, before.replace('Test Project', 'Typed Name'))).toMatchObject({ ok: false })
      expect(read()).toContain('Disk Change')
    })

    it('saves edited text while a step elsewhere is still unfinished, but adds no new mistakes', () => {
      const service = defined(svc)
      service.update(withModel(service.load(), ''))
      const before = service.getSource()
      expect(service.saveSource(before, `${before}# a note\n`)).toEqual({ ok: true })
      const saved = service.getSource()
      expect(service.saveSource(saved, saved.replace('version: 1', 'version: 7'))).toMatchObject({ ok: false })
    })

    it('takes an outside edit as an update when everything here is saved', async () => {
      const service = defined(svc)
      const ast = service.load()
      await settle(300)
      service.update(withModel(ast, 'ollama/first'))
      await settle()
      write(read().replace('Test Project', 'Disk Change'))
      await settle()

      expect(events.map((e) => e.type)).toEqual(['updated'])
    })

    it('writes nothing over an outside edit until a version is chosen, then keeps the rest of the file', async () => {
      const service = defined(svc)
      const ast = service.load()
      await settle(300)
      service.update(withModel(ast, 'ollama/mine'))
      write(SAMPLE_YAML.replace('Test Project', 'Disk Change'))
      await settle(1200)
      expect(events.map((e) => e.type)).toContain('conflict')
      expect(read()).not.toContain('ollama/mine')

      service.update(withModel(ast, 'ollama/mine-again'))
      await settle()
      expect(read()).not.toContain('ollama/mine')
      expect(events.at(-1)).toMatchObject({ type: 'conflict' })

      service.resolveConflict(withModel(ast, 'ollama/mine-again'))
      expect(read()).toContain('ollama/mine-again')
      expect(read()).toContain('Disk Change')
    })

    it('notices an outside edit also before the system reports it', () => {
      const service = defined(svc)
      service.update(withModel(service.load(), 'ollama/mine'))
      write(SAMPLE_YAML.replace('Test Project', 'Disk Change'))
      service.flush()
      expect(events.map((e) => e.type)).toEqual(['conflict'])
      expect(read()).toContain('Disk Change')
      expect(read()).not.toContain('ollama/mine')
      // Opened again, it still has what the person did
      expect(defined(service.load().pipelines['default']).steps[0]).toMatchObject({ model: 'ollama/mine' })
    })

    it('saves an edit that is still waiting when the builder is opened again', () => {
      const service = defined(svc)
      service.update(withModel(service.load(), 'ollama/quick'))
      expect(defined(service.load().pipelines['default']).steps[0]).toMatchObject({ model: 'ollama/quick' })
      expect(read()).toContain('ollama/quick')
    })
  })

  it('keeps every step field through a load and a save', async () => {
    const steps = [
      { type: 'invoke-model', name: 'plan', model: 'ollama/a', plannerOutput: true, continue_on_error: true },
      { type: 'run-shell', name: 'shell', command: 'ls', continue_on_error: true },
      { type: 'run-tests', name: 'tests', continue_on_error: true },
      { type: 'per-item', name: 'each', subPipelineName: 'default', waitForAll: true },
      { type: 'handoff', name: 'next', targetPipelineName: 'default', humanStop: true }
    ]
    writeFileSync(join(tmpDir, 'shopfloor.yaml'), JSON.stringify({ version: 1, pipelines: { default: { steps } } }), 'utf8')
    svc = new AstService(tmpDir, () => undefined)
    const ast = svc.load()
    const pipeline = defined(ast.pipelines['default'])
    const nodes = defined(pipeline.nodes).map((n, i) => (i === 1 ? { ...n, riskyAction: true, budgetLimitTokens: 500 } : n))
    svc.update({ ...ast, pipelines: { default: { ...pipeline, nodes } } })
    await svc.destroy()

    svc = new AstService(tmpDir, () => undefined)
    const reloaded = defined(svc.load().pipelines['default'])
    expect(reloaded.steps).toEqual(steps)
    expect(defined(reloaded.nodes)[1]).toMatchObject({ riskyAction: true, budgetLimitTokens: 500 })
  })
})

describe('comments and layout (ADR-003)', () => {
  let dir: string
  const file = (): string => join(dir, 'shopfloor.yaml')

  beforeEach(() => {
    dir = makeTmpDir()
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

  /** Loads the text, makes one edit in the app, and returns what is on disk afterwards. */
  async function edit(text: string, change: (pipeline: PipelineData) => PipelineData): Promise<string> {
    writeFileSync(file(), text, 'utf8')
    const service = new AstService(dir, () => undefined)
    const ast = service.load()
    service.update({ ...ast, pipelines: { ...ast.pipelines, default: change(ast.pipelines['default']) } })
    await service.destroy()
    return readFileSync(file(), 'utf8')
  }

  const GRAPH = `version: 1
project:
  name: Test
pipelines:
  # Runs for every task
  default:
    # The work itself
    nodes:
      # Cheap model first
      - id: write
        name: write
        step:
          type: invoke-model
          name: write
          model: ollama/small # change to a larger one if needed
          my_own_field: kept
        inputPorts: []
        outputPorts:
          - { id: out, name: out, type: any, order: 0 } # one line on purpose
        rules: []

      # Never skip this
      - id: verify
        name: verify
        step:
          type: run-tests
          name: verify
          command: pnpm test
        inputPorts: []
        outputPorts: []
        rules: []
    edges: []
    entryPoints: [] # started by hand
`

  it('changes only the line that was edited on the canvas', async () => {
    const saved = await edit(GRAPH, (p) =>
      replaceStep(p, 'write', { ...p.steps[0], model: 'ollama/large' })
    )
    expect(saved).toBe(GRAPH.replace('ollama/small', 'ollama/large'))
  })

  it('keeps the comments of the other steps when one is added or removed', async () => {
    const added = await edit(GRAPH, (p) => {
      const nodes = defined(p.nodes)
      return { ...p, nodes: [nodes[0], { ...nodes[1], id: 'new', name: 'new' }, nodes[1]] }
    })
    expect(added).toMatch(/- id: new[\s\S]*# Never skip this\n {6}- id: verify/)

    const removed = await edit(GRAPH, (p) => ({ ...p, nodes: defined(p.nodes).slice(1) }))
    expect(removed).not.toContain('id: write')
    for (const comment of ['# Runs for every task', '# The work itself', '# Never skip this', '# started by hand']) {
      expect(removed).toContain(comment)
    }
  })

  it('moves the comments along when an older list of steps is saved as a graph', async () => {
    const saved = await edit(
      `version: 1
project:
  name: Test
pipelines:
  default:
    # In this order
    steps:
      - type: run-shell # fast
        name: lint
        command: pnpm lint
      # Slow, so last
      - type: run-tests
        name: verify
`,
      (p) => replaceStep(p, 'node-0', { ...p.steps[0], command: 'pnpm lint --fix' })
    )
    expect(saved).toMatch(/# In this order\n {4}nodes:/)
    expect(saved).toContain('type: run-shell # fast')
    expect(saved).toMatch(/# Slow, so last\n {6}- id: node-1/)
    expect(saved).toContain('command: pnpm lint --fix')
    expect(saved).not.toContain('steps:')
  })

  it('still saves a file that shares parts through anchors', async () => {
    const text = GRAPH.replace('rules: []', 'rules: &none []').replace('edges: []', 'edges: *none')
    const saved = await edit(text, (p) => replaceStep(p, 'verify', { ...p.steps[1], name: 'verify-2' }))
    expect(saved).toContain('name: verify-2')
    expect(new AstService(dir, () => undefined).load().pipelines['default'].nodes).toHaveLength(2)
  })

  it('says on which line an edit made in the text is wrong', () => {
    writeFileSync(file(), GRAPH, 'utf8')
    const service = new AstService(dir, () => undefined)
    service.load()
    const bad = GRAPH.replace('rules: []', 'rules:\n          - { id: r, kind: loop, scope: agent, when: { kind: failure } }')
    const line = bad.split('\n').findIndex((l) => l.includes('kind: loop')) + 1
    expect(service.saveSource(GRAPH, bad)).toMatchObject({ ok: false, line })
    expect(service.saveSource(GRAPH, GRAPH.replace('version: 1', 'version: 7'))).toMatchObject({ ok: false, line: 1 })
    expect(readFileSync(file(), 'utf8')).toBe(GRAPH)
    void service.destroy()
  })
})
