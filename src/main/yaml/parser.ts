import { parseDocument } from 'yaml'
import type {
  ShopfloorConfig,
  Pipeline,
  PipelineStep,
  InvokeModelStep,
  RunShellStep,
  RunTestsStep,
  HumanGateStep,
  IfGradeBelowStep,
  CustomStep,
  StepLibraryItem,
  UnknownStep,
  ParseError,
  ParseResult,
  ImprovementDimension,
  CustomAgent
} from '@shared/pipeline-types'
import { parseRunSpace } from '../../shared/run-space'
import { parseToolServers } from '../../shared/tool-servers'
import { decodeNode, decodeEdge, decodeEntryPoint } from '@shared/pipeline-graph'
import { lineAt, lineOfOffset } from './positions'

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function unknownToPlain(value: unknown): unknown {
  if (value === null || value === undefined) return value
  if (typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(unknownToPlain)
  const obj = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(obj)) {
    out[key] = unknownToPlain(obj[key])
  }
  return out
}

// Exported for pipeline-generator.ts (M2-06): the one existing "decode a
// step from a plain-JS object" function, reused there to decode an LLM's
// generated nodes through the exact same path hand-authored YAML goes
// through, rather than a second parallel decoder.
export function parseStep(raw: unknown): PipelineStep {
  const step = parseKnownStep(raw)
  // On any step, so that one which can't have them says so
  const secrets = (raw as { secrets?: unknown } | null)?.secrets
  return secrets != null && typeof secrets === 'object' && !Array.isArray(secrets) ? { ...step, secrets: secrets as Record<string, string> } : step
}

function parseKnownStep(raw: unknown): PipelineStep {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { type: 'unknown', name: '<invalid>' }
  }
  const obj = raw as Record<string, unknown>
  const type = typeof obj['type'] === 'string' ? obj['type'] : 'unknown'
  const name = typeof obj['name'] === 'string' ? obj['name'] : ''

  switch (type) {
    case 'invoke-model': {
      const step: InvokeModelStep = {
        type: 'invoke-model',
        name,
        model: typeof obj['model'] === 'string' ? obj['model'] : ''
      }
      if (typeof obj['system_prompt'] === 'string') step.system_prompt = obj['system_prompt']
      if (typeof obj['run_space'] === 'boolean') step.run_space = obj['run_space']
      if (typeof obj['continue_on_error'] === 'boolean')
        step.continue_on_error = obj['continue_on_error']
      if (typeof obj['cache_output'] === 'boolean') step.cache_output = obj['cache_output']
      if (typeof obj['plannerOutput'] === 'boolean') step.plannerOutput = obj['plannerOutput']
      if (Array.isArray(obj['mcp_servers'])) {
        step.mcp_servers = obj['mcp_servers'].filter((v) => typeof v === 'string')
      }
      if (Array.isArray(obj['tools'])) step.tools = obj['tools'].filter((v) => typeof v === 'string')
      if (Array.isArray(obj['library'])) {
        step.library = obj['library'].filter((v): v is StepLibraryItem => {
          const item = v as Partial<StepLibraryItem> | null
          return typeof item?.name === 'string' && ['persona', 'prompt', 'skill'].includes(item.kind ?? '')
        })
      }
      return step
    }
    case 'run-shell': {
      const step: RunShellStep = {
        type: 'run-shell',
        name,
        command: typeof obj['command'] === 'string' ? obj['command'] : ''
      }
      if (typeof obj['run_space'] === 'boolean') step.run_space = obj['run_space']
      if (typeof obj['continue_on_error'] === 'boolean')
        step.continue_on_error = obj['continue_on_error']
      if (Array.isArray(obj['touches_files']))
        step.touches_files = obj['touches_files'].filter((v) => typeof v === 'string')
      return step
    }
    case 'run-tests': {
      const step: RunTestsStep = { type: 'run-tests', name }
      if (typeof obj['command'] === 'string') step.command = obj['command']
      if (typeof obj['run_space'] === 'boolean') step.run_space = obj['run_space']
      if (typeof obj['continue_on_error'] === 'boolean')
        step.continue_on_error = obj['continue_on_error']
      return step
    }
    case 'human-gate': {
      const step: HumanGateStep = { type: 'human-gate', name }
      if (typeof obj['prompt'] === 'string') step.prompt = obj['prompt']
      if (typeof obj['approve_label'] === 'string') step.approve_label = obj['approve_label']
      if (typeof obj['reject_label'] === 'string') step.reject_label = obj['reject_label']
      if (typeof obj['continue_on_error'] === 'boolean')
        step.continue_on_error = obj['continue_on_error']
      return step
    }
    case 'if-grade-below': {
      const step: IfGradeBelowStep = {
        type: 'if-grade-below',
        name,
        dimension: typeof obj['dimension'] === 'string' ? obj['dimension'] : '',
        threshold: typeof obj['threshold'] === 'string' ? obj['threshold'] : ''
      }
      if (typeof obj['then_pipeline'] === 'string') step.then_pipeline = obj['then_pipeline']
      if (typeof obj['else_pipeline'] === 'string') step.else_pipeline = obj['else_pipeline']
      return step
    }
    case 'custom': {
      const step: CustomStep = {
        type: 'custom',
        name,
        exec: typeof obj['exec'] === 'string' ? obj['exec'] : ''
      }
      if (Array.isArray(obj['inputs'])) step.inputs = obj['inputs'].filter((v) => typeof v === 'string')
      if (Array.isArray(obj['outputs'])) step.outputs = obj['outputs'].filter((v) => typeof v === 'string')
      if (typeof obj['timeout'] === 'number') step.timeout = obj['timeout']
      if (typeof obj['continue_on_error'] === 'boolean')
        step.continue_on_error = obj['continue_on_error']
      if (Array.isArray(obj['touches_files']))
        step.touches_files = obj['touches_files'].filter((v) => typeof v === 'string')
      return step
    }
    default: {
      // Unknown step type — never crash, preserve all fields
      const unknown: UnknownStep = { type: type, name }
      for (const [k, v] of Object.entries(obj)) {
        if (k !== 'type' && k !== 'name') unknown[k] = unknownToPlain(v)
      }
      return unknown
    }
  }
}

function parsePipeline(raw: unknown): Pipeline {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { steps: [] }
  }
  const obj = raw as Record<string, unknown>

  if (Array.isArray(obj['nodes'])) {
    // Graph-shaped pipeline (Milestone 1) — decode nodes/edges/entryPoints
    // directly; `steps` is left as the node order's steps so any consumer
    // that only reads `steps` still sees something sensible.
    const nodes = obj['nodes'].map((n: unknown) => decodeNode(n, parseStep))
    const edges = Array.isArray(obj['edges']) ? obj['edges'].map((e: unknown) => decodeEdge(e)) : []
    const entryPoints = Array.isArray(obj['entryPoints'])
      ? obj['entryPoints'].map((e: unknown) => decodeEntryPoint(e))
      : []
    return { steps: nodes.map((n) => n.step), nodes, edges, entryPoints }
  }

  const steps = Array.isArray(obj['steps']) ? obj['steps'].map(parseStep) : []
  return { steps }
}

// ---------------------------------------------------------------------------
// Main parser
// ---------------------------------------------------------------------------

/** A pipeline and every pipeline its steps can start. */
function pipelinesUsedBy(name: string, pipelines: Record<string, unknown>): Set<string> {
  const used = new Set([name])
  for (const current of used) {
    for (const step of parsePipeline(pipelines[current]).steps as Array<Record<string, unknown>>) {
      for (const key of ['subPipelineName', 'targetPipelineName', 'then_pipeline', 'else_pipeline']) {
        const next = step[key]
        if (typeof next === 'string' && next in pipelines) used.add(next)
      }
    }
  }
  return used
}

/**
 * With `forPipeline`, unfinished steps are reported only where that pipeline
 * would reach them, so that half-built pipelines don't stop the others.
 */
export function parseShopfloorYaml(content: string, forPipeline?: string): ParseResult {
  const errors: ParseError[] = []
  const positionOf = (offset: number): { line: number; column: number } => ({
    line: lineOfOffset(content, offset),
    column: offset - content.lastIndexOf('\n', offset - 1)
  })

  let doc
  try {
    doc = parseDocument(content, { keepSourceTokens: true })
  } catch (e) {
    return {
      config: null,
      errors: [
        {
          line: 1,
          column: 1,
          message: e instanceof Error ? e.message : 'Failed to parse YAML'
        }
      ]
    }
  }

  // Report any YAML syntax errors from the document
  if (doc.errors && doc.errors.length > 0) {
    for (const yamlErr of doc.errors) {
      const pos = yamlErr.pos ? yamlErr.pos[0] : 0
      // The library adds the position and a copy of the text to the reason.
      const message = yamlErr.message.split(/ at line \d+, column \d+/)[0]
      errors.push({ ...positionOf(pos), message })
    }
    return { config: null, errors }
  }

  // Convert to plain JS object for structured access
  const raw = doc.toJS() as Record<string, unknown> | null

  if (!raw || typeof raw !== 'object') {
    return {
      config: null,
      errors: [{ line: 1, column: 1, message: 'YAML file is empty or not an object' }]
    }
  }

  // Helper: get line/column for a top-level key
  function posFor(key: string): { line: number; column: number } {
    try {
      // doc.contents is a YAMLMap; find the pair whose key matches
      const contents = doc.contents
      if (contents != null && typeof contents === 'object' && 'items' in contents) {
        const items = (contents as { items: Array<{ key: unknown; value: unknown }> }).items
        for (const pair of items) {
          const pairKey = pair.key as { value?: unknown; range?: [number, number, number] }
          if (pairKey?.value === key && pairKey?.range != null) {
            return positionOf(pairKey.range[0])
          }
        }
      }
    } catch {
      // ignore
    }
    return { line: 1, column: 1 }
  }

  // ---- version ----------------------------------------------------------------
  if (!('version' in raw) || raw['version'] === null || raw['version'] === undefined) {
    const pos = posFor('version')
    errors.push({
      ...pos,
      message: 'version is required',
      field: 'version'
    })
  } else if (raw['version'] !== 1) {
    const pos = posFor('version')
    errors.push({
      ...pos,
      message: `unsupported version: ${raw['version']} (only v1 supported)`,
      field: 'version'
    })
  }

  // ---- project.name -----------------------------------------------------------
  const projectRaw = raw['project']
  if (
    !projectRaw ||
    typeof projectRaw !== 'object' ||
    !(projectRaw as Record<string, unknown>)['name']
  ) {
    const pos = posFor('project')
    errors.push({
      ...pos,
      message: 'project.name is required',
      field: 'project.name'
    })
  }

  // ---- pipelines --------------------------------------------------------------
  if (!raw['pipelines'] || typeof raw['pipelines'] !== 'object') {
    const pos = posFor('pipelines')
    errors.push({
      ...pos,
      message: 'pipelines is required',
      field: 'pipelines'
    })
  }

  // ---- run_space ----------------------------------------------------------------
  // Read by the Isolated run space itself (run-space/limits.ts). Checked here to show a mistake in its place.
  try {
    parseRunSpace(raw['run_space'])
  } catch (err) {
    errors.push({ ...posFor('run_space'), message: (err as Error).message.replace(' in shopfloor.yaml', ''), field: 'run_space' })
  }

  if (errors.length > 0) {
    return { config: null, errors }
  }

  // ---- step-level required-field validation -----------------------------
  // There was no step-level validation at all before this (only the
  // top-level checks above existed) — invoke-model's `model` and custom's
  // `exec` are validated the same way here since neither had real validation
  // to match previously.
  const loopRawForValidation =
    raw['improvement_loop'] && typeof raw['improvement_loop'] === 'object'
      ? (raw['improvement_loop'] as Record<string, unknown>)
      : {}
  const dimensionNamesForValidation = (
    Array.isArray(loopRawForValidation['dimensions'])
      ? (loopRawForValidation['dimensions'] as ImprovementDimension[])
      : []
  ).map((d) => d.name)

  const stepValidationErrors: ParseError[] = []
  const pipelinesForValidation = raw['pipelines'] as Record<string, unknown>
  const checked = forPipeline != null ? pipelinesUsedBy(forPipeline, pipelinesForValidation) : null
  for (const [pipelineKey, pipelineVal] of Object.entries(pipelinesForValidation)) {
    if (checked?.has(pipelineKey) === false) continue
    const pipeline = parsePipeline(pipelineVal)
    for (const [index, step] of pipeline.steps.entries()) {
      const path = pipeline.nodes != null ? ['nodes', index, 'step'] : ['steps', index]
      const line = (field: string): number => lineAt(content, doc, ['pipelines', pipelineKey, ...path, field])
      const label = step.name || '(unnamed step)'
      if (step.type === 'invoke-model' && !(step as InvokeModelStep).model) {
        stepValidationErrors.push({
          line: line('model'),
          column: 1,
          message: `pipelines.${pipelineKey}.${label}: model is required`,
          field: 'model'
        })
      } else if (step.type === 'custom' && !(step as CustomStep).exec) {
        stepValidationErrors.push({
          line: line('exec'),
          column: 1,
          message: `pipelines.${pipelineKey}.${label}: exec is required`,
          field: 'exec'
        })
      } else if (step.type === 'if-grade-below') {
        const ifStep = step as IfGradeBelowStep
        if (!ifStep.dimension || !ifStep.threshold) {
          stepValidationErrors.push({
            line: line('dimension'),
            column: 1,
            message: `pipelines.${pipelineKey}.${label}: dimension and threshold are required`,
            field: 'dimension'
          })
        } else if (!dimensionNamesForValidation.includes(ifStep.dimension)) {
          stepValidationErrors.push({
            line: line('dimension'),
            column: 1,
            message: `pipelines.${pipelineKey}.${label}: dimension "${ifStep.dimension}" is not configured in improvement_loop.dimensions`,
            field: 'dimension'
          })
        }
      }
      if (!step.name) {
        stepValidationErrors.push({
          line: line('name'),
          column: 1,
          message: `pipelines.${pipelineKey}: every step requires a name`,
          field: 'name'
        })
      }
    }
  }
  if (stepValidationErrors.length > 0) {
    return { config: null, errors: stepValidationErrors }
  }

  // ---- Build config with defaults ---------------------------------------------
  const projectObj = projectRaw as Record<string, unknown>
  const outputRaw =
    projectObj['output'] && typeof projectObj['output'] === 'object'
      ? (projectObj['output'] as Record<string, unknown>)
      : {}

  const pipelinesRaw = raw['pipelines'] as Record<string, unknown>
  const pipelines: ShopfloorConfig['pipelines'] = {} as ShopfloorConfig['pipelines']

  if (!('default' in pipelinesRaw)) {
    pipelines['default'] = { steps: [] }
  }
  for (const [key, val] of Object.entries(pipelinesRaw)) {
    pipelines[key] = parsePipeline(val)
  }

  const envRaw =
    raw['environment'] && typeof raw['environment'] === 'object'
      ? (raw['environment'] as Record<string, unknown>)
      : {}

  const loopRaw =
    raw['improvement_loop'] && typeof raw['improvement_loop'] === 'object'
      ? (raw['improvement_loop'] as Record<string, unknown>)
      : {}

  const triggersRaw =
    loopRaw['triggers'] && typeof loopRaw['triggers'] === 'object'
      ? (loopRaw['triggers'] as Record<string, unknown>)
      : {}

  const dimensions = Array.isArray(loopRaw['dimensions'])
    ? (loopRaw['dimensions'] as ImprovementDimension[])
    : []

  const integrationsRaw =
    raw['integrations'] && typeof raw['integrations'] === 'object'
      ? (raw['integrations'] as Record<string, unknown>)
      : undefined

  const portsRaw = Array.isArray(envRaw['ports']) ? envRaw['ports'] : []

  const agents = Array.isArray(raw['agents'])
    ? (raw['agents'] as CustomAgent[])
    : undefined

  const toolServers = parseToolServers(raw['mcp_servers'])

  const config: ShopfloorConfig = {
    version: 1,
    ...(Object.keys(toolServers).length > 0 ? { mcp_servers: toolServers } : {}),
    project: {
      name: String(projectObj['name']),
      max_worktrees:
        typeof projectObj['max_worktrees'] === 'number' ? projectObj['max_worktrees'] : 3,
      output: {
        mode:
          outputRaw['mode'] === 'pr' ||
          outputRaw['mode'] === 'branch' ||
          outputRaw['mode'] === 'local'
            ? outputRaw['mode']
            : 'branch'
      }
    },
    pipelines,
    environment: {
      ports: portsRaw as Array<{ name: string }>,
      setup:
        envRaw['setup'] != null && typeof envRaw['setup'] === 'object'
          ? (envRaw['setup'])
          : undefined,
      teardown:
        envRaw['teardown'] != null && typeof envRaw['teardown'] === 'object'
          ? (envRaw['teardown'])
          : undefined,
      // QA fix round (M4): `start` (M4-01/M4-06's `environment.start` dev
      // server launch command) was never mapped here at all — only
      // `ports`/`setup`/`teardown` were. Every config built directly in a
      // test (`makeConfig` helpers, etc.) sets `environment.start` by hand,
      // so no test ever caught that a config loaded from a *real*
      // shopfloor.yaml on disk always lost it, silently making
      // `startDevServer` a permanent no-op for every real project. Same
      // read pattern as `setup`/`teardown` immediately above.
      start:
        envRaw['start'] != null && typeof envRaw['start'] === 'object'
          ? (envRaw['start'])
          : undefined
    },
    improvement_loop: {
      dimensions,
      triggers: {
        after_every:
          typeof triggersRaw['after_every'] === 'boolean'
            ? triggersRaw['after_every']
            : undefined,
        every_n: typeof triggersRaw['every_n'] === 'number' ? triggersRaw['every_n'] : undefined,
        schedule:
          typeof triggersRaw['schedule'] === 'string' || triggersRaw['schedule'] === null
            ? triggersRaw['schedule']
            : undefined,
        manual:
          typeof triggersRaw['manual'] === 'boolean' ? triggersRaw['manual'] : undefined,
        backoff:
          triggersRaw['backoff'] && typeof triggersRaw['backoff'] === 'object'
            ? (triggersRaw['backoff'] as { min_interval_minutes: number })
            : undefined
      }
    }
  }

  if (agents !== undefined) config.agents = agents

  if (integrationsRaw !== undefined) {
    const githubRaw =
      integrationsRaw['github'] && typeof integrationsRaw['github'] === 'object'
        ? (integrationsRaw['github'] as Record<string, unknown>)
        : undefined
    const linearRaw =
      integrationsRaw['linear'] && typeof integrationsRaw['linear'] === 'object'
        ? (integrationsRaw['linear'] as Record<string, unknown>)
        : undefined

    config.integrations = {}
    if (githubRaw !== undefined) {
      config.integrations.github = {
        repo:
          typeof githubRaw['repo'] === 'string'
            ? githubRaw['repo']
            : (githubRaw['repo'] as null) ?? null
      }
    }
    if (linearRaw !== undefined) {
      config.integrations.linear = {
        team_id:
          typeof linearRaw['team_id'] === 'string'
            ? linearRaw['team_id']
            : (linearRaw['team_id'] as null) ?? null
      }
    }
  }

  return { config, errors: [] }
}
