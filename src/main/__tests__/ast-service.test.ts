import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { AstService } from '../yaml/ast-service'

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
    rmSync(tmpDir, { recursive: true, force: true })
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
    svc = new AstService(tmpDir, (event, payload) => {
      if (event === 'updated') updatedAST = payload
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
    svc = new AstService(tmpDir, (event, payload) => {
      if (event === 'conflict') conflictPayload = payload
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
})
