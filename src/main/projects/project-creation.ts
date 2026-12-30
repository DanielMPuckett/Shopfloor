import { stringify } from 'yaml'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { app } from 'electron'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { withGraph } from '../../shared/pipeline-graph'
import { SAMPLE_NAME, samplePipeline, sampleFiles } from '../../shared/sample-project'
import { starterPipeline, type ProjectSetup } from '../../shared/starter-pipelines'

const execFileAsync = promisify(execFile)

// ---------------------------------------------------------------------------
// Projects root — where "clone" and "new" place their directories.
//
// There is no existing app-wide "projects root" convention to reuse: today
// every registered project is a folder the user already had somewhere on
// disk (chosen via the native "open folder" dialog), so nothing in this
// codebase roots project directories under the app itself. Clone and New
// both need *somewhere* to materialize a fresh directory, so this picks one
// sensible default — a "Shopfloor" folder under the OS documents directory —
// and creates it on demand. "Open folder" is untouched and keeps using
// whatever path the user picks.
// ---------------------------------------------------------------------------

export function getProjectsRoot(): string {
  const root = join(app.getPath('documents'), 'Shopfloor')
  mkdirSync(root, { recursive: true })
  return root
}

// ---------------------------------------------------------------------------
// Error shape — mirrors GithubOutputError's reason-coded pattern
// (src/main/integrations/github.ts) so callers can distinguish failure
// kinds without parsing message text.
// ---------------------------------------------------------------------------

export type ProjectCreationErrorReason =
  | 'invalid_url'
  | 'invalid_name'
  | 'dir_exists'
  | 'auth_required'
  | 'network_error'
  | 'clone_failed'

export class ProjectCreationError extends Error {
  readonly reason: ProjectCreationErrorReason
  constructor(message: string, reason: ProjectCreationErrorReason) {
    super(message)
    this.reason = reason
  }
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Sanitize a candidate directory/project name — no path separators, no empty string. */
function sanitizeName(raw: string): string {
  const trimmed = raw.trim()
  return trimmed.replace(/[\\/:*?"<>|]+/g, '-')
}

/** Derive a directory name from a repo URL, e.g. "https://github.com/foo/bar.git" -> "bar". */
function deriveNameFromRepoUrl(repoUrl: string): string {
  const trimmed = repoUrl.trim().replace(/\/+$/, '')
  const lastSegment = trimmed.split(/[\\/]/).pop() ?? ''
  const withoutGitSuffix = lastSegment.replace(/\.git$/i, '')
  return sanitizeName(withoutGitSuffix)
}

/** Pick a free directory name under `root`, suffixing with -2, -3, ... on collision. */
function pickAvailableDir(root: string, baseName: string): string {
  let candidate = join(root, baseName)
  let suffix = 2
  while (existsSync(candidate)) {
    candidate = join(root, `${baseName}-${suffix}`)
    suffix += 1
  }
  return candidate
}

/** Map a git CLI failure's stderr to a ProjectCreationError reason. */
function classifyCloneFailure(message: string): ProjectCreationErrorReason {
  const lower = message.toLowerCase()
  if (
    lower.includes('could not resolve host') ||
    lower.includes('unable to access') ||
    lower.includes('network is unreachable') ||
    lower.includes('timed out') ||
    lower.includes('could not read from remote repository') && lower.includes('connect')
  ) {
    return 'network_error'
  }
  if (
    lower.includes('authentication failed') ||
    lower.includes('permission denied') ||
    lower.includes('could not read username') ||
    lower.includes('terminal prompts disabled') ||
    lower.includes('repository not found') // private repo w/o auth surfaces as "not found"
  ) {
    return 'auth_required'
  }
  return 'clone_failed'
}

// ---------------------------------------------------------------------------
// Clone — clone a GitHub (or any git) repo into the projects root
// ---------------------------------------------------------------------------

export interface ClonedProject {
  path: string
  name: string
}

export async function cloneProject(repoUrl: string): Promise<ClonedProject> {
  const trimmedUrl = repoUrl.trim()
  if (!trimmedUrl) {
    throw new ProjectCreationError('Repository URL is required.', 'invalid_url')
  }

  const baseName = deriveNameFromRepoUrl(trimmedUrl)
  if (!baseName) {
    throw new ProjectCreationError(
      `Could not determine a project name from "${repoUrl}".`,
      'invalid_url'
    )
  }

  const root = getProjectsRoot()
  const targetPath = pickAvailableDir(root, baseName)

  try {
    await execFileAsync('git', ['clone', trimmedUrl, targetPath])
  } catch (err) {
    // Clean up — git may create the target directory before failing partway
    // through the clone (e.g. auth failure, bad URL after initial handshake).
    // No partial directory and no DB row should survive a failed clone.
    if (existsSync(targetPath)) {
      rmSync(targetPath, { recursive: true, force: true })
    }
    const stderr = (err as { stderr?: string }).stderr ?? (err as Error).message
    const reason = classifyCloneFailure(stderr)
    const detail = stderr.trim().split('\n').pop() ?? stderr.trim()
    throw new ProjectCreationError(`Failed to clone repository: ${detail}`, reason)
  }

  return { path: targetPath, name: baseName }
}

// ---------------------------------------------------------------------------
// New — scaffold a brand-new, empty project
// ---------------------------------------------------------------------------

export interface ScaffoldedProject {
  path: string
  name: string
}

export function scaffoldNewProject(name: string): ScaffoldedProject {
  const sanitized = sanitizeName(name)
  if (!sanitized) {
    throw new ProjectCreationError('Project name is required.', 'invalid_name')
  }

  const root = getProjectsRoot()
  const targetPath = join(root, sanitized)
  if (existsSync(targetPath)) {
    throw new ProjectCreationError(
      `A project directory named "${sanitized}" already exists.`,
      'dir_exists'
    )
  }

  mkdirSync(join(targetPath, '.shopfloor'), { recursive: true })

  // Minimal shopfloor.yaml with zero pipelines — not a template. Milestone 2's
  // pipeline-from-description flow is what populates `pipelines` later; the
  // setup wizard (ProjectSetupWizard -> project:create-shopfloor-yaml)
  // overwrites this with the user's chosen name/worktrees/output settings
  // right after, same as the open-folder and clone flows.
  const yaml = `version: 1

project:
  name: ${sanitized}

pipelines: {}
`
  writeFileSync(join(targetPath, 'shopfloor.yaml'), yaml, 'utf8')

  return { path: targetPath, name: sanitized }
}

/** The `shopfloor.yaml` that project setup writes. */
export function newProjectYaml(config: ProjectSetup): string {
  const { steps, ...graph } = starterPipeline(config.pipeline ?? { kind: 'empty' })
  const pipeline = steps.length > 0 ? graph : { steps }
  return `version: 1

project:
  name: ${stringify(config.name, { lineWidth: 0 }).trim()}
  max_worktrees: ${config.maxWorktrees}
  output:
    mode: ${config.outputMode}

${stringify({ pipelines: { default: pipeline } }).trim()}

environment:
  ports: []
  setup: {}
  teardown: {}

improvement_loop:
  dimensions: []
  triggers:
    manual: true

integrations:
  github:
    repo: null
  linear:
    team_id: null
`
}

/** A folder name for a project that Shopfloor makes, which isn't taken yet. */
function freeName(base: string): string {
  const root = getProjectsRoot()
  let name = base
  for (let number = 2; existsSync(join(root, name)); number++) name = `${base}-${number}`
  return name
}

/** A small project to learn in. Its pipeline has one command, so it needs no AI and no account. */
export function scaffoldPracticeProject(): ScaffoldedProject & { files: string[] } {
  const name = freeName('practice')
  const project = scaffoldNewProject(name)
  const { steps: _steps, ...pipeline } = withGraph({ steps: [{ type: 'run-shell', name: 'greet', command: 'echo Hello from Shopfloor > greeting.txt' }] })
  const setup = { version: 1, project: { name, max_worktrees: 1, output: { mode: 'local' } }, pipelines: { default: pipeline } }
  writeFileSync(join(project.path, 'shopfloor.yaml'), stringify(setup, { lineWidth: 0 }), 'utf8')
  writeFileSync(join(project.path, 'about-me.txt'), 'My name is ...\n', 'utf8')
  return { ...project, files: ['about-me.txt'] }
}

/** A project whose pipeline takes one task through three tools (src/shared/sample-project.ts). */
export function scaffoldSampleProject(model: string): ScaffoldedProject & { files: string[] } {
  const name = freeName(SAMPLE_NAME)
  const project = scaffoldNewProject(name)
  const { steps: _steps, ...pipeline } = samplePipeline(model)
  const setup = { version: 1, project: { name, max_worktrees: 1, output: { mode: 'local' } }, pipelines: { default: pipeline } }
  writeFileSync(join(project.path, 'shopfloor.yaml'), stringify(setup, { lineWidth: 0 }), 'utf8')
  const files = sampleFiles()
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(project.path, file)), { recursive: true })
    writeFileSync(join(project.path, file), content)
  }
  return { ...project, files: Object.keys(files) }
}
