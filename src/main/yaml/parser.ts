import { parseDocument } from 'yaml'
import type {
  ShopfloorConfig,
  Pipeline,
  PipelineStep,
  InvokeModelStep,
  RunShellStep,
  RunTestsStep,
  UnknownStep,
  ParseError,
  ParseResult,
  ImprovementDimension,
  CustomAgent
} from '@shared/pipeline-types'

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

function parseStep(raw: unknown): PipelineStep {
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
      if (typeof obj['continue_on_error'] === 'boolean')
        step.continue_on_error = obj['continue_on_error']
      return step
    }
    case 'run-shell': {
      const step: RunShellStep = {
        type: 'run-shell',
        name,
        command: typeof obj['command'] === 'string' ? obj['command'] : ''
      }
      if (typeof obj['continue_on_error'] === 'boolean')
        step.continue_on_error = obj['continue_on_error']
      return step
    }
    case 'run-tests': {
      const step: RunTestsStep = { type: 'run-tests', name }
      if (typeof obj['command'] === 'string') step.command = obj['command']
      if (typeof obj['continue_on_error'] === 'boolean')
        step.continue_on_error = obj['continue_on_error']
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
  const steps = Array.isArray(obj['steps']) ? obj['steps'].map(parseStep) : []
  return { steps }
}

// ---------------------------------------------------------------------------
// Main parser
// ---------------------------------------------------------------------------

export function parseShopfloorYaml(content: string): ParseResult {
  const errors: ParseError[] = []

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
      const lp = doc.lineCounter?.linePos(pos) ?? { line: 1, col: 1 }
      errors.push({ line: lp.line, column: lp.col, message: yamlErr.message })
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
            const lp = doc.lineCounter?.linePos(pairKey.range[0]) ?? { line: 1, col: 1 }
            return { line: lp.line, column: lp.col }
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

  if (errors.length > 0) {
    return { config: null, errors }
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

  const gatesRaw =
    raw['gates'] && typeof raw['gates'] === 'object'
      ? (raw['gates'] as Record<string, unknown>)
      : {}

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

  const config: ShopfloorConfig = {
    version: 1,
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
    gates: {
      after_spec:
        typeof gatesRaw['after_spec'] === 'boolean' ? gatesRaw['after_spec'] : undefined,
      after_implementation:
        typeof gatesRaw['after_implementation'] === 'boolean'
          ? gatesRaw['after_implementation']
          : undefined,
      after_tests:
        typeof gatesRaw['after_tests'] === 'boolean' ? gatesRaw['after_tests'] : undefined,
      before_merge:
        typeof gatesRaw['before_merge'] === 'boolean' ? gatesRaw['before_merge'] : undefined
    },
    environment: {
      ports: portsRaw as Array<{ name: string }>,
      setup:
        envRaw['setup'] != null && typeof envRaw['setup'] === 'object'
          ? (envRaw['setup'])
          : undefined,
      teardown:
        envRaw['teardown'] != null && typeof envRaw['teardown'] === 'object'
          ? (envRaw['teardown'])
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
