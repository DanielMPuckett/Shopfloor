import { describe, it, expect } from 'vitest'
import { parseDocument } from 'yaml'
import { parseShopfloorYaml } from '../yaml/parser'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const MINIMAL_YAML = `
version: 1

project:
  name: my-app

pipelines:
  default:
    steps: []


environment:
  ports: []

improvement_loop:
  dimensions: []
  triggers:
    manual: true
`.trim()

const FULL_SPEC_YAML = `
version: 1

project:
  name: my-app
  max_worktrees: 3
  output:
    mode: pr

pipelines:
  default:
    steps: []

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
    repo: owner/repo
  linear:
    team_id: null
`.trim()

const ALL_STEP_TYPES_YAML = `
version: 1

project:
  name: step-types-test

pipelines:
  default:
    steps:
      - type: invoke-model
        name: Run spec agent
        model: claude-opus-4-5
        system_prompt: You are a helpful assistant.
        continue_on_error: false
      - type: run-shell
        name: Install deps
        command: pnpm install
        continue_on_error: true
      - type: run-tests
        name: Run vitest
        command: pnpm test

environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`.trim()

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('parseShopfloorYaml', () => {
  describe('valid minimal config', () => {
    it('parses without errors', () => {
      const result = parseShopfloorYaml(MINIMAL_YAML)
      expect(result.errors).toHaveLength(0)
      expect(result.config).not.toBeNull()
    })

    it('sets default max_worktrees to 3 when omitted', () => {
      const result = parseShopfloorYaml(MINIMAL_YAML)
      expect(result.config?.project.max_worktrees).toBe(3)
    })

    it('sets default output.mode to branch when omitted', () => {
      const result = parseShopfloorYaml(MINIMAL_YAML)
      expect(result.config?.project.output.mode).toBe('branch')
    })
  })

  describe('missing required fields', () => {
    it('returns a ParseError when version is missing', () => {
      const yaml = `
project:
  name: my-app
pipelines:
  default:
    steps: []
      `.trim()
      const result = parseShopfloorYaml(yaml)
      expect(result.config).toBeNull()
      expect(result.errors.some((e) => e.field === 'version')).toBe(true)
      expect(result.errors.some((e) => e.message.includes('version is required'))).toBe(true)
    })

    it('returns a ParseError when project.name is missing', () => {
      const yaml = `
version: 1
project:
  max_worktrees: 3
pipelines:
  default:
    steps: []
      `.trim()
      const result = parseShopfloorYaml(yaml)
      expect(result.config).toBeNull()
      expect(result.errors.some((e) => e.field === 'project.name')).toBe(true)
      expect(result.errors.some((e) => e.message.includes('project.name is required'))).toBe(true)
    })

    it('returns a ParseError for unsupported version', () => {
      const yaml = `
version: 2
project:
  name: my-app
pipelines:
  default:
    steps: []
      `.trim()
      const result = parseShopfloorYaml(yaml)
      expect(result.config).toBeNull()
      expect(result.errors.some((e) => e.message.includes('unsupported version: 2'))).toBe(true)
    })
  })

  describe('unknown step types', () => {
    it('parses an unknown step type as UnknownStep without crashing', () => {
      const yaml = `
version: 1
project:
  name: my-app
pipelines:
  default:
    steps:
      - type: some-future-step
        name: Future step
        custom_field: value
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
      `.trim()
      const result = parseShopfloorYaml(yaml)
      expect(result.errors).toHaveLength(0)
      expect(result.config).not.toBeNull()
      const unkCfg = result.config
      if (!unkCfg) throw new Error('config is null')
      const step = unkCfg.pipelines.default.steps[0]
      expect(step.type).toBe('some-future-step')
      expect(step.name).toBe('Future step')
      // Extra fields are preserved
      expect((step as Record<string, unknown>)['custom_field']).toBe('value')
    })
  })

  describe('round-trip / comment preservation', () => {
    it('preserves YAML comments when re-serialized via parseDocument', () => {
      const yamlWithComment = `
# This is a top-level comment
version: 1
project:
  name: my-app
      `.trim()

      const doc = parseDocument(yamlWithComment)
      const serialized = String(doc)
      expect(serialized).toContain('# This is a top-level comment')
    })
  })

  describe('full spec example', () => {
    it('parses the full spec example config correctly', () => {
      const result = parseShopfloorYaml(FULL_SPEC_YAML)
      expect(result.errors).toHaveLength(0)
      expect(result.config).not.toBeNull()

      const cfg = result.config
      if (!cfg) throw new Error('config is null')
      expect(cfg.version).toBe(1)
      expect(cfg.project.name).toBe('my-app')
      expect(cfg.project.max_worktrees).toBe(3)
      expect(cfg.project.output.mode).toBe('pr')
      expect(cfg.integrations?.github?.repo).toBe('owner/repo')
      expect(cfg.integrations?.linear?.team_id).toBeNull()
      expect(cfg.improvement_loop.triggers.manual).toBe(true)
    })
  })

  it('opens a file that still has the old gates section', () => {
    const result = parseShopfloorYaml(FULL_SPEC_YAML + '\ngates:\n  after_spec: true\n')
    expect(result.errors).toHaveLength(0)
    expect(result.config).not.toHaveProperty('gates')
  })

  describe('step type parsing', () => {
    it('parses invoke-model, run-shell, and run-tests step types correctly', () => {
      const result = parseShopfloorYaml(ALL_STEP_TYPES_YAML)
      expect(result.errors).toHaveLength(0)
      expect(result.config).not.toBeNull()

      const cfg = result.config
      if (!cfg) throw new Error('config is null')
      const steps = cfg.pipelines.default.steps
      expect(steps).toHaveLength(3)

      const invokeStep = steps[0]
      expect(invokeStep.type).toBe('invoke-model')
      expect(invokeStep.name).toBe('Run spec agent')
      if (invokeStep.type === 'invoke-model') {
        expect(invokeStep.model).toBe('claude-opus-4-5')
        expect(invokeStep.system_prompt).toBe('You are a helpful assistant.')
        expect(invokeStep.continue_on_error).toBe(false)
      }

      const shellStep = steps[1]
      expect(shellStep.type).toBe('run-shell')
      expect(shellStep.name).toBe('Install deps')
      if (shellStep.type === 'run-shell') {
        expect(shellStep.command).toBe('pnpm install')
        expect(shellStep.continue_on_error).toBe(true)
      }

      const testStep = steps[2]
      expect(testStep.type).toBe('run-tests')
      expect(testStep.name).toBe('Run vitest')
      if (testStep.type === 'run-tests') {
        expect(testStep.command).toBe('pnpm test')
      }
    })
  })

  describe('error positions', () => {
    it('says on which line a mistake is', () => {
      const line = (yaml: string): number => parseShopfloorYaml(yaml).errors[0].line
      const start = 'version: 1\nproject:\n  name: my-app\npipelines:\n  default:\n'
      expect(line('version: 1\n\nproject: {}\npipelines: {}\n')).toBe(3)
      expect(line(`${start}    steps:\n      - type: run-shell\n        name: a\n      - type: invoke-model\n        name: b\n`)).toBe(9)
      expect(line(`${start}    nodes:\n      - id: x\n        step:\n          type: invoke-model\n          name: b\n          model: ""\n`)).toBe(11)

      const [broken] = parseShopfloorYaml(`${start}    steps: [\n`).errors
      expect(broken.line).toBeGreaterThan(5)
      expect(broken.message).not.toMatch(/at line|\n/)
    })

    it('includes line numbers in ParseErrors', () => {
      const yaml = `project:\n  name: my-app\npipelines:\n  default:\n    steps: []`
      const result = parseShopfloorYaml(yaml)
      expect(result.errors.length).toBeGreaterThan(0)
      for (const err of result.errors) {
        expect(typeof err.line).toBe('number')
        expect(typeof err.column).toBe('number')
        expect(err.line).toBeGreaterThan(0)
      }
    })
  })

  describe('human-gate and custom steps', () => {
    const yaml = (stepYaml: string): string => `
version: 1
project:
  name: step-types-test
pipelines:
  default:
    steps:
${stepYaml}
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`.trim()

    it('parses a human-gate step with all fields', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: human-gate
        name: Review changes
        prompt: Please review before continuing
        approve_label: Ship it
        reject_label: Send back`
        )
      )
      expect(result.errors).toHaveLength(0)
      const step = result.config?.pipelines.default.steps[0]
      expect(step?.type).toBe('human-gate')
      if (step?.type === 'human-gate') {
        expect(step.prompt).toBe('Please review before continuing')
        expect(step.approve_label).toBe('Ship it')
        expect(step.reject_label).toBe('Send back')
      }
    })

    it('parses a custom step with inputs/outputs/timeout', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: custom
        name: Lint
        exec: ./scripts/lint.sh
        inputs: [API_KEY]
        outputs: [lint_report]
        timeout: 120`
        )
      )
      expect(result.errors).toHaveLength(0)
      const step = result.config?.pipelines.default.steps[0]
      expect(step?.type).toBe('custom')
      if (step?.type === 'custom') {
        expect(step.exec).toBe('./scripts/lint.sh')
        expect(step.inputs).toEqual(['API_KEY'])
        expect(step.outputs).toEqual(['lint_report'])
        expect(step.timeout).toBe(120)
      }
    })

    it('returns a ParseError when a custom step is missing exec', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: custom
        name: Lint`
        )
      )
      expect(result.config).toBeNull()
      expect(result.errors.some((e) => e.field === 'exec')).toBe(true)
    })

    it('returns a ParseError when an invoke-model step is missing model', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: invoke-model
        name: Generate`
        )
      )
      expect(result.config).toBeNull()
      expect(result.errors.some((e) => e.field === 'model')).toBe(true)
    })

    it('returns a ParseError when a step is missing a name', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: human-gate
        prompt: Review?`
        )
      )
      expect(result.config).toBeNull()
      expect(result.errors.some((e) => e.field === 'name')).toBe(true)
    })
  })

  describe('if-grade-below step and invoke-model mcp_servers', () => {
    const yaml = (stepYaml: string, dimensionsYaml = '[]'): string => `
version: 1
project:
  name: step-types-test
pipelines:
  default:
    steps:
${stepYaml}
environment:
  ports: []
improvement_loop:
  dimensions: ${dimensionsYaml}
  triggers:
    manual: true
`.trim()

    it('parses an if-grade-below step with all fields when its dimension is configured', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: if-grade-below
        name: Check spec adherence
        dimension: spec_adherence
        threshold: C
        then_pipeline: fix
        else_pipeline: continue`,
          '[{name: spec_adherence}]'
        )
      )
      expect(result.errors).toHaveLength(0)
      const step = result.config?.pipelines.default.steps[0]
      expect(step?.type).toBe('if-grade-below')
      if (step?.type === 'if-grade-below') {
        expect(step.dimension).toBe('spec_adherence')
        expect(step.threshold).toBe('C')
        expect(step.then_pipeline).toBe('fix')
        expect(step.else_pipeline).toBe('continue')
      }
    })

    it('returns a ParseError when dimension is not configured in improvement_loop.dimensions', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: if-grade-below
        name: Check spec adherence
        dimension: nonexistent_dimension
        threshold: C`
        )
      )
      expect(result.config).toBeNull()
      expect(result.errors.some((e) => e.field === 'dimension')).toBe(true)
    })

    it('returns a ParseError when if-grade-below is missing dimension or threshold', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: if-grade-below
        name: Check spec adherence`
        )
      )
      expect(result.config).toBeNull()
      expect(result.errors.some((e) => e.field === 'dimension')).toBe(true)
    })

    it('parses mcp_servers on an invoke-model step', () => {
      const result = parseShopfloorYaml(
        yaml(
          `      - type: invoke-model
        name: Agent
        model: claude-sonnet-5-5
        mcp_servers: [playwright, filesystem]`
        )
      )
      expect(result.errors).toHaveLength(0)
      const step = result.config?.pipelines.default.steps[0]
      expect(step?.type).toBe('invoke-model')
      if (step?.type === 'invoke-model') {
        expect(step.mcp_servers).toEqual(['playwright', 'filesystem'])
      }
    })
  })
})

describe('parseShopfloorYaml for one pipeline', () => {
  const yaml = (extra: string): string => `version: 1
project:
  name: Test
pipelines:
  ready:
    steps:
      - { type: run-shell, name: a, command: 'true' }
${extra}  unfinished:
    steps:
      - { type: invoke-model, name: b, model: '' }
`

  it('ignores unfinished steps in pipelines it never starts', () => {
    expect(parseShopfloorYaml(yaml('')).errors).toHaveLength(1)
    const { config, errors } = parseShopfloorYaml(yaml(''), 'ready')
    expect(errors).toEqual([])
    expect(config?.pipelines).toHaveProperty('unfinished')
    expect(parseShopfloorYaml(yaml(''), 'unfinished').errors[0].message).toContain('model is required')
  })

  it('still reports them in a pipeline that one of its steps starts', () => {
    const each = '      - { type: per-item, name: each, subPipelineName: unfinished, waitForAll: true }\n'
    expect(parseShopfloorYaml(yaml(each), 'ready').errors[0].message).toContain('pipelines.unfinished.b')
  })
})

it('shows a mistake in the limits of the run space where it is', () => {
  const { errors } = parseShopfloorYaml('version: 1\nproject:\n  name: x\npipelines: {}\nrun_space:\n  network: ["*"]\n')
  expect(errors).toMatchObject([{ line: 5, field: 'run_space', message: expect.stringContaining('run_space, network.0: Write an address') }])
})
