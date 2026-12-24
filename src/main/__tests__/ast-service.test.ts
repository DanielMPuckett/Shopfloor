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
