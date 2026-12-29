import {
  AlertCircle, Bot, ExternalLink, GitBranch, Hand, Layers, SquareTerminal, Terminal, TestTube, Wrench, type LucideIcon
} from 'lucide-react'
import type { PipelineStep } from '@shared/pipeline-types'
import { findTool, toolCall } from '@shared/tools'

export interface StepKind {
  type: PipelineStep['type']
  label: string
  description: string
  icon: LucideIcon
  /** The settings a new step of this kind starts with. */
  initial: PipelineStep
  /** One line under the step on the flowchart. */
  summary: (step: Record<string, unknown>) => string
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export const STEP_KINDS: StepKind[] = [
  {
    type: 'invoke-model',
    label: 'Agent',
    description: 'An AI model does the work',
    icon: Bot,
    initial: { type: 'invoke-model', name: 'agent', model: 'anthropic/claude-sonnet-5-5' },
    summary: (s) => text(s['model'])
  },
  {
    type: 'run-shell',
    label: 'Command',
    description: 'Run a command and record what it prints',
    icon: Terminal,
    initial: { type: 'run-shell', name: 'command', command: '' },
    summary: (s) => text(s['command'])
  },
  {
    type: 'run-tests',
    label: 'Tests',
    description: 'Run the project’s tests',
    icon: TestTube,
    initial: { type: 'run-tests', name: 'test' },
    summary: (s) => text(s['command']) || 'default test command'
  },
  {
    type: 'human-gate',
    label: 'Human',
    description: 'Wait for a person to approve',
    icon: Hand,
    initial: { type: 'human-gate', name: 'review', prompt: 'Please review before continuing.' },
    summary: () => 'waits for you'
  },
  {
    type: 'if-grade-below',
    label: 'Decision',
    description: 'Choose a pipeline by grade',
    icon: GitBranch,
    initial: { type: 'if-grade-below', name: 'grade-check', dimension: '', threshold: 'B' },
    summary: (s) => `${text(s['dimension']) || 'grade'} below ${text(s['threshold'])}`
  },
  {
    type: 'per-item',
    label: 'Per item',
    description: 'Run a pipeline once for each item',
    icon: Layers,
    initial: { type: 'per-item', name: 'each-item', subPipelineName: '', waitForAll: true },
    summary: (s) => (text(s['subPipelineName']) ? `runs ${text(s['subPipelineName'])}` : '')
  },
  {
    type: 'handoff',
    label: 'Hand off',
    description: 'Start another pipeline with the results',
    icon: ExternalLink,
    initial: { type: 'handoff', name: 'hand-off', targetPipelineName: '' },
    summary: (s) => (text(s['targetPipelineName']) ? `starts ${text(s['targetPipelineName'])}` : '')
  },
  {
    type: 'custom',
    label: 'Custom',
    description: 'Run your own program with typed inputs and outputs',
    icon: SquareTerminal,
    initial: { type: 'custom', name: 'custom', exec: '' },
    summary: (s) => text(s['exec'])
  }
]

/** A tool of Shopfloor's own. It is saved as a program to run, with the command every tool has. */
export const TOOL_KIND: Omit<StepKind, 'type' | 'initial'> = {
  label: 'Tool',
  description: 'Use one of Shopfloor’s tools, such as a check',
  icon: Wrench,
  summary: (s) => {
    const call = toolCall(s as unknown as PipelineStep)
    const tool = findTool(call?.tool ?? '')
    return tool?.actions.find((a) => a.id === call?.action)?.name ?? call?.tool ?? ''
  }
}

export function stepKind(step: PipelineStep): StepKind {
  if (toolCall(step) != null) return { ...TOOL_KIND, type: step.type, initial: step }
  return (
    STEP_KINDS.find((k) => k.type === step.type) ?? {
      type: step.type,
      label: step.type,
      description: '',
      icon: AlertCircle,
      initial: step,
      summary: () => ''
    }
  )
}
