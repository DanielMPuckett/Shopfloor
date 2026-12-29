import type Database from 'better-sqlite3'
import type { InvokeModelStep, StepLibraryItem } from '@shared/pipeline-types'
import type { ImprovedSkill } from '../game/improved-skills'
import { listLocalCopies, type LocalLibraryCopy } from './library-service'

/** The project's own copies (ADR-012) of the items a step names. Throws when any is missing, naming all that are. */
export function findStepLibraryItems(projectDb: Database.Database, items: StepLibraryItem[]): LocalLibraryCopy[] {
  const copies = listLocalCopies(projectDb)
  const found = items.map(
    ({ kind, name }) =>
      copies.filter((c) => c.kind === kind && c.name === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] ??
      `${kind} "${name}"`
  )
  const missing = found.filter((f) => typeof f === 'string')
  if (missing.length > 0) {
    throw new Error(`Not in this project's library: ${missing.join(', ')}. Choose again in the step's settings.`)
  }
  return found.filter((f) => typeof f !== 'string')
}

/**
 * The step with its library items written into its instructions, which every
 * AI tool receives the same way: who the agent is, what to do, then skills.
 */
export function withLibraryItems(step: InvokeModelStep, copies: Array<LocalLibraryCopy | ImprovedSkill>): InvokeModelStep {
  if (copies.length === 0) return step
  const text = (kind: LocalLibraryCopy['kind']): string[] => copies.filter((c) => c.kind === kind).map((c) => c.content.trim())
  const skills = copies.filter((c) => c.kind === 'skill').map((c) => `# Skill: ${c.name}\n\n${c.content.trim()}`)
  return {
    ...step,
    system_prompt: [...text('persona'), ...text('prompt'), step.system_prompt?.trim() ?? '', ...skills]
      .filter((part) => part !== '')
      .join('\n\n')
  }
}

/** For the run's record, so that it stays clear later what the agent was told. */
export function describeLibraryItems(copies: Array<LocalLibraryCopy | ImprovedSkill>): string {
  const each = copies.map((c) => !('originVersion' in c) ? `skill "${c.name}", improved after a low grade` : `${c.kind} "${c.name}" version ${c.originVersion}${c.isDirty ? ', changed in this project' : ''}`)
  return `Given to the agent: ${each.join('; ')}`
}
