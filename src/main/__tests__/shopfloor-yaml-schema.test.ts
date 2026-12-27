import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import Ajv from 'ajv'
import { parse } from 'yaml'

const schema = JSON.parse(readFileSync(join(__dirname, '../../schemas/shopfloor-yaml.schema.json'), 'utf8')) as object
const ajv = new Ajv({ allErrors: true, strict: false })
const validate = ajv.compile(schema)

function validOrThrow(doc: unknown): void {
  const ok = validate(doc)
  if (!ok) throw new Error(JSON.stringify(validate.errors, null, 2))
  expect(ok).toBe(true)
}

describe('shopfloor-yaml.schema.json (graph schema v2)', () => {
  it('validates an old flat-step YAML file', () => {
    const doc = parse(`
version: 1
project:
  name: Flat Project
pipelines:
  default:
    steps:
      - type: invoke-model
        name: implement
        model: anthropic/claude-sonnet-5-5
      - type: run-tests
        name: verify
gates: {}
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers: {}
`)
    validOrThrow(doc)
  })

  it('validates a new graph-shaped YAML file with nodes/edges/entryPoints/rules', () => {
    const doc = parse(`
version: 1
project:
  name: Graph Project
pipelines:
  default:
    nodes:
      - id: n1
        name: implement
        step:
          type: invoke-model
          name: implement
          model: anthropic/claude-sonnet-5-5
        inputPorts:
          - id: in
            type: any
            minItems: 0
            maxItems: null
            allowsMixedTypes: true
        outputPorts:
          - id: out
            type: any
            minItems: 0
            maxItems: null
            allowsMixedTypes: true
        rules: []
      - id: n2
        name: verify
        step:
          type: run-tests
          name: verify
        inputPorts:
          - id: in
            type: any
            minItems: 1
            maxItems: null
            allowsMixedTypes: true
        outputPorts:
          - id: out
            type: any
            minItems: 0
            maxItems: null
            allowsMixedTypes: true
        rules:
          - id: r1
            kind: loop
            tier: overridable
            governanceScope: both
            loopBackEdgeId: e1
            maxIterations: 3
    edges:
      - id: e1
        sourceNodeId: n1
        sourcePortId: out
        targetNodeId: n2
        targetPortId: in
    entryPoints:
      - id: entry-manual
        kind: manual
        targetNodeId: n1
gates: {}
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers: {}
`)
    validOrThrow(doc)
  })

  it('rejects a loop rule with no maxIterations/loopBackEdgeId', () => {
    const doc = parse(`
version: 1
project:
  name: Bad Project
pipelines:
  default:
    nodes:
      - id: n1
        name: a
        step:
          type: run-shell
          name: a
          command: echo hi
        inputPorts: []
        outputPorts: []
        rules:
          - id: r1
            kind: loop
            tier: overridable
            governanceScope: both
    edges: []
    entryPoints: []
gates: {}
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers: {}
`)
    expect(validate(doc)).toBe(false)
  })

  it('validates an existing ports/setup/teardown-only environment block with no `start` (M4-01 additive check)', () => {
    const doc = parse(`
version: 1
project:
  name: Env Project
pipelines:
  default:
    steps:
      - type: run-shell
        name: build
        command: npm run build
gates: {}
environment:
  ports:
    - name: web
  setup:
    unix: ./setup.sh
    windows: setup.bat
  teardown:
    unix: ./teardown.sh
    windows: teardown.bat
improvement_loop:
  dimensions: []
  triggers: {}
`)
    validOrThrow(doc)
  })

  it('validates a new `environment.start` dev-server launch command (M4-01)', () => {
    const doc = parse(`
version: 1
project:
  name: Env Project With Start
pipelines:
  default:
    steps:
      - type: run-shell
        name: build
        command: npm run build
gates: {}
environment:
  ports:
    - name: web
  setup:
    unix: ./setup.sh
  start:
    unix: npm run dev
    windows: npm run dev
improvement_loop:
  dimensions: []
  triggers: {}
`)
    validOrThrow(doc)
  })

  it('rejects a pipeline with neither steps nor nodes', () => {
    const doc = {
      version: 1,
      project: { name: 'x' },
      pipelines: { default: {} },
      gates: {},
      environment: { ports: [] },
      improvement_loop: { dimensions: [], triggers: {} }
    }
    expect(validate(doc)).toBe(false)
  })
})
