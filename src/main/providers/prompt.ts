import type { InvokeModelStep, RunContext } from '../../shared/provider-types'

/** Added for an agent step, which works alone: nobody sees its questions. */
export const AGENT_RULES = [
  'You are working in your own copy of the project, which is the current folder. Do the task by changing files here.',
  'You can only change files in this folder. Do not commit, push or switch branches: Shopfloor saves your changes when the run ends.',
  'Nobody can answer questions while you work. Where something is unclear, make a sensible choice and say which one you made.'
].join('\n')

/** The prompt for the command-line agents, which take a single text. */
export function buildCliPrompt(step: InvokeModelStep, context: RunContext): string {
  return [
    `Task: ${context.taskTitle}`,
    context.taskDescription,
    context.inputText ?? '',
    `Execute step "${step.name}".`,
    step.system_prompt != null ? `\nInstructions: ${step.system_prompt}` : '',
    context.canEdit === true ? `\n${AGENT_RULES}` : ''
  ]
    .filter((s) => s !== '')
    .join('\n')
}
