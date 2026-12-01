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

gates: {}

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

gates:
  after_spec: true
  before_merge: true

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

gates: {}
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
gates: {}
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
      expect(cfg.gates.after_spec).toBe(true)
      expect(cfg.gates.before_merge).toBe(true)
      expect(cfg.integrations?.github?.repo).toBe('owner/repo')
      expect(cfg.integrations?.linear?.team_id).toBeNull()
      expect(cfg.improvement_loop.triggers.manual).toBe(true)
    })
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
})
