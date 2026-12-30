import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { parse } from 'yaml'

// ---------------------------------------------------------------------------
// Mock electron — app.getPath('documents') resolves to a scratch dir we fully
// control and clean up after each test.
// ---------------------------------------------------------------------------

const scratchRoot = join(tmpdir(), `shopfloor-project-creation-test-${Date.now()}`)

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn((name: string) => (name === 'documents' ? scratchRoot : scratchRoot))
  }
}))

// ---------------------------------------------------------------------------
// Mock child_process.execFile — same convention as worktree.test.ts
// ---------------------------------------------------------------------------

const mockExecFile = vi.fn()

vi.mock('child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args)
}))

function setupExecFileSuccess(onInvoke?: (targetPath: string) => void): void {
  mockExecFile.mockImplementation(
    (
      _cmd: string,
      args: string[],
      callback: (err: Error | null, out: { stdout: string; stderr: string }) => void
    ) => {
      const targetPath = args[args.length - 1]
      // Simulate `git clone` actually creating the target directory.
      mkdirSync(targetPath, { recursive: true })
      onInvoke?.(targetPath)
      callback(null, { stdout: '', stderr: '' })
    }
  )
}

function setupExecFileFailure(stderr: string, createPartialDir = true): void {
  mockExecFile.mockImplementation(
    (
      _cmd: string,
      args: string[],
      callback: (err: Error | null, out: { stdout: string; stderr: string }) => void
    ) => {
      const targetPath = args[args.length - 1]
      if (createPartialDir) {
        // Simulate git creating the target dir before the clone itself fails.
        mkdirSync(targetPath, { recursive: true })
      }
      const err = new Error(`Command failed: git clone\n${stderr}`) as Error & {
        stderr?: string
      }
      err.stderr = stderr
      callback(err, { stdout: '', stderr })
    }
  )
}

beforeEach(() => {
  mkdirSync(scratchRoot, { recursive: true })
  vi.clearAllMocks()
})

afterEach(() => {
  rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5 })
})

// ---------------------------------------------------------------------------
// cloneProject
// ---------------------------------------------------------------------------

describe('cloneProject', () => {
  it('clones into the projects root and returns the resulting path/name', async () => {
    const { cloneProject } = await import('../projects/project-creation')
    setupExecFileSuccess()

    const result = await cloneProject('https://github.com/owner/my-repo.git')

    expect(result.name).toBe('my-repo')
    expect(result.path).toBe(join(scratchRoot, 'Shopfloor', 'my-repo'))
    expect(existsSync(result.path)).toBe(true)
    expect(mockExecFile).toHaveBeenCalledWith(
      'git',
      ['clone', 'https://github.com/owner/my-repo.git', result.path],
      expect.any(Function)
    )
  })

  it('picks a free directory name on collision', async () => {
    const { cloneProject } = await import('../projects/project-creation')
    const projectsRoot = join(scratchRoot, 'Shopfloor')
    mkdirSync(join(projectsRoot, 'my-repo'), { recursive: true })
    setupExecFileSuccess()

    const result = await cloneProject('https://github.com/owner/my-repo.git')

    expect(result.path).toBe(join(projectsRoot, 'my-repo-2'))
  })

  it('rejects an empty URL without shelling out', async () => {
    const { cloneProject, ProjectCreationError } = await import('../projects/project-creation')

    await expect(cloneProject('   ')).rejects.toBeInstanceOf(ProjectCreationError)
    expect(mockExecFile).not.toHaveBeenCalled()
  })

  it('cleans up the partial directory and surfaces a clear error on auth failure', async () => {
    const { cloneProject, ProjectCreationError } = await import('../projects/project-creation')
    setupExecFileFailure('remote: Authentication failed for repository')

    let caught: unknown
    try {
      await cloneProject('https://github.com/owner/private-repo.git')
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(ProjectCreationError)
    expect((caught as InstanceType<typeof ProjectCreationError>).reason).toBe('auth_required')

    // No partial directory left behind.
    const expectedPath = join(scratchRoot, 'Shopfloor', 'private-repo')
    expect(existsSync(expectedPath)).toBe(false)
  })

  it('cleans up and classifies a network failure', async () => {
    const { cloneProject, ProjectCreationError } = await import('../projects/project-creation')
    setupExecFileFailure('fatal: unable to access: Could not resolve host: github.com')

    let caught: unknown
    try {
      await cloneProject('https://github.com/owner/unreachable.git')
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(ProjectCreationError)
    expect((caught as InstanceType<typeof ProjectCreationError>).reason).toBe('network_error')
    expect(existsSync(join(scratchRoot, 'Shopfloor', 'unreachable'))).toBe(false)
  })

  it('cleans up and classifies a generic clone failure (bad URL)', async () => {
    const { cloneProject, ProjectCreationError } = await import('../projects/project-creation')
    setupExecFileFailure("fatal: repository 'bad-url' does not appear to be a git repository")

    let caught: unknown
    try {
      await cloneProject('not-a-real-url')
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(ProjectCreationError)
    expect((caught as InstanceType<typeof ProjectCreationError>).reason).toBe('clone_failed')
  })
})

// ---------------------------------------------------------------------------
// scaffoldNewProject
// ---------------------------------------------------------------------------

describe('scaffoldNewProject', () => {
  it('creates a minimal .shopfloor/ + shopfloor.yaml with zero pipelines', async () => {
    const { scaffoldNewProject } = await import('../projects/project-creation')

    const result = scaffoldNewProject('brand-new-project')

    expect(result.path).toBe(join(scratchRoot, 'Shopfloor', 'brand-new-project'))
    expect(existsSync(join(result.path, '.shopfloor'))).toBe(true)

    const yamlPath = join(result.path, 'shopfloor.yaml')
    expect(existsSync(yamlPath)).toBe(true)
    const yaml = readFileSync(yamlPath, 'utf8')
    expect(yaml).toContain('pipelines: {}')
  })

  it('throws dir_exists without touching disk when the name collides', async () => {
    const { scaffoldNewProject, ProjectCreationError } = await import(
      '../projects/project-creation'
    )
    scaffoldNewProject('dup-project')

    expect(() => scaffoldNewProject('dup-project')).toThrowError(ProjectCreationError)
    try {
      scaffoldNewProject('dup-project')
    } catch (err) {
      expect((err as InstanceType<typeof ProjectCreationError>).reason).toBe('dir_exists')
    }
  })

  it('rejects an empty/whitespace-only name', async () => {
    const { scaffoldNewProject, ProjectCreationError } = await import(
      '../projects/project-creation'
    )

    expect(() => scaffoldNewProject('   ')).toThrowError(ProjectCreationError)
  })

  it('the produced shopfloor.yaml parses cleanly with no errors', async () => {
    const { scaffoldNewProject } = await import('../projects/project-creation')
    const { parseShopfloorYaml } = await import('../yaml/parser')

    const result = scaffoldNewProject('parses-fine')
    const yaml = readFileSync(join(result.path, 'shopfloor.yaml'), 'utf8')
    const { config, errors } = parseShopfloorYaml(yaml)

    expect(errors).toEqual([])
    expect(config?.pipelines).toBeDefined()
  })
})

describe('newProjectYaml', () => {
  it('is a valid file without the old gates section, whatever the project is called', async () => {
    const { newProjectYaml } = await import('../projects/project-creation')
    const { parseShopfloorYaml } = await import('../yaml/parser')
    const yaml = newProjectYaml({ name: 'shop: "front" #2', maxWorktrees: 2, outputMode: 'pr' })

    const { config, errors } = parseShopfloorYaml(yaml)
    expect(errors).toEqual([])
    expect(config?.project).toEqual({ name: 'shop: "front" #2', max_worktrees: 2, output: { mode: 'pr' } })
    expect(yaml).not.toContain('gates')
  })
})

// ---------------------------------------------------------------------------
// scaffoldPracticeProject
// ---------------------------------------------------------------------------

describe('scaffoldPracticeProject', () => {
  it('makes a project with a pipeline that needs no AI, and never uses a folder that is there', async () => {
    const { scaffoldPracticeProject } = await import('../projects/project-creation')

    const first = scaffoldPracticeProject()
    const second = scaffoldPracticeProject()

    expect(first.path).toBe(join(scratchRoot, 'Shopfloor', 'practice'))
    expect(second.name).toBe('practice-2')
    expect(readFileSync(join(first.path, 'about-me.txt'), 'utf8')).toContain('My name is')
    const config = parse(readFileSync(join(first.path, 'shopfloor.yaml'), 'utf8')) as { pipelines: Record<string, unknown> }
    expect(JSON.stringify(config.pipelines['default'])).toContain('echo Hello from Shopfloor > greeting.txt')
    expect(JSON.stringify(config)).not.toContain('invoke-model')
  })
})

describe('scaffoldSampleProject', () => {
  it('makes a project with a circuit, a recording and a valid pipeline for the chosen model', async () => {
    const { scaffoldSampleProject } = await import('../projects/project-creation')
    const { parseShopfloorYaml } = await import('../yaml/parser')

    const { path, files } = scaffoldSampleProject('ollama/some')

    expect(files).toEqual(['circuits/station.circuit.yaml', 'captures/station.pcapng'])
    expect(files.every((file) => existsSync(join(path, file)))).toBe(true)
    const { config, errors } = parseShopfloorYaml(readFileSync(join(path, 'shopfloor.yaml'), 'utf8'))
    expect(errors).toEqual([])
    expect(config?.pipelines['default'].nodes?.map((n) => n.name)).toEqual(['is it ready', 'repair', 'check the wiring', 'check the traffic', 'look at it'])
    expect(scaffoldSampleProject('ollama/some').name).toBe('garden-station-2')
  })
})
