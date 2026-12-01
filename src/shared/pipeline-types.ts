// Shared pipeline types — used by both main process and renderer

export interface ShopfloorConfig {
  version: 1
  project: {
    name: string
    max_worktrees: number
    output: {
      mode: 'pr' | 'branch' | 'local'
    }
  }
  agents?: CustomAgent[]
  pipelines: {
    default: Pipeline
    [key: string]: Pipeline
  }
  gates: {
    after_spec?: boolean
    after_implementation?: boolean
    after_tests?: boolean
    before_merge?: boolean
  }
  environment: {
    ports: Array<{ name: string }>
    setup?: { unix?: string; windows?: string }
    teardown?: { unix?: string; windows?: string }
  }
  improvement_loop: {
    dimensions: ImprovementDimension[]
    triggers: {
      after_every?: boolean
      every_n?: number
      schedule?: string | null
      manual?: boolean
      backoff?: { min_interval_minutes: number }
    }
  }
  integrations?: {
    github?: { repo: string | null }
    linear?: { team_id: string | null }
  }
}

export interface Pipeline {
  steps: PipelineStep[]
}

export type PipelineStep =
  | InvokeModelStep
  | RunShellStep
  | RunTestsStep
  | HumanGateStep
  | IfGradeBelowStep
  | CustomStep
  | UnknownStep

export interface InvokeModelStep {
  type: 'invoke-model'
  name: string
  model: string
  system_prompt?: string
  continue_on_error?: boolean
}

export interface RunShellStep {
  type: 'run-shell'
  name: string
  command: string
  continue_on_error?: boolean
}

export interface RunTestsStep {
  type: 'run-tests'
  name: string
  command?: string
  continue_on_error?: boolean
}

export interface HumanGateStep {
  type: 'human-gate'
  name: string
  prompt?: string
  approve_label?: string
  reject_label?: string
  continue_on_error?: boolean
}

export interface IfGradeBelowStep {
  type: 'if-grade-below'
  name: string
  dimension: string
  threshold: string
  then_pipeline?: string
  else_pipeline?: string
}

export interface CustomStep {
  type: 'custom'
  name: string
  exec: string
  inputs?: string[]
  outputs?: string[]
  timeout?: number
  continue_on_error?: boolean
}

export interface UnknownStep {
  type: string
  name: string
  [key: string]: unknown
}

export interface CustomAgent {
  name: string
  model: string
  system_prompt?: string
  phases?: string[]
}

export interface ImprovementDimension {
  name: string
  trigger_rewrite_below?: string
  on_trigger?: string[]
}

// Pipeline AST — the serializable view the pipeline builder works with
export interface PipelineAST {
  projectName: string
  pipelines: Record<string, PipelineData>
  activePipeline: string
}

export interface PipelineData {
  steps: PipelineStep[]
}

export interface PipelineConflict {
  disk: PipelineAST
  ui: PipelineAST
}

export interface ParseError {
  line: number
  column: number
  message: string
  field?: string
}

export interface ParseResult {
  config: ShopfloorConfig | null
  errors: ParseError[]
}
