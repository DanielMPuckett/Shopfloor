import type { PipelineData, PipelineStep } from './pipeline-types'
import { NEW_RULE, saveRule } from './pipeline-rules'
import { withGraph } from './pipeline-graph'

/** The pipelines a new project can start with. */
export type StarterPipeline =
  | { kind: 'write-and-test'; model: string; testCommand: string }
  | { kind: 'write-and-review'; model: string }
  | { kind: 'empty' }

/** What project setup asks the person. */
export interface ProjectSetup {
  name: string
  maxWorktrees: number
  outputMode: 'pr' | 'branch' | 'local'
  pipeline?: StarterPipeline
}

/** What setup can find out about a folder before it asks anything. */
export interface ProjectFacts {
  /** The project already has pipelines, so setup must not write over them. */
  hasPipelines: boolean
  testCommand: string | null
  hasRemote: boolean
}

export function starterPipeline(starter: StarterPipeline): PipelineData {
  if (starter.kind === 'empty') return { steps: [] }

  const write: PipelineStep = {
    type: 'invoke-model',
    name: 'write',
    model: starter.model,
    system_prompt: 'Do the task by changing the files in this project. Keep to the way the project already does things.'
  }
  if (starter.kind === 'write-and-test') {
    const pipeline = withGraph({ steps: [write, { type: 'run-tests', name: 'test', command: starter.testCommand }] })
    const [first, second] = pipeline.nodes ?? []
    return saveRule(pipeline, second.id, {
      ...NEW_RULE,
      text: 'The tests must pass',
      otherwise: 'go-back',
      targetNodeId: first.id
    })
  }
  return withGraph({
    steps: [
      write,
      {
        type: 'invoke-model',
        name: 'review',
        model: starter.model,
        system_prompt:
          'Another agent has just changed the files in this project for the task. Read its changes. Fix mistakes and anything the task asks for that is missing. Then say what you checked and what you changed.'
      },
      { type: 'human-gate', name: 'approve', prompt: 'Keep these changes?' }
    ]
  })
}
