import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type { ImprovementDimension } from '../../shared/pipeline-types'

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

/** Where the skill for a graded dimension is kept. Low grades improve it. */
export function improvedSkillPath(projectPath: string, dimension: string): string {
  return join(projectPath, '.claude', 'skills', slugify(dimension), 'SKILL.md')
}

export interface ImprovedSkill {
  kind: 'skill'
  name: string
  content: string
}

/**
 * The skills that low grades led to. They are read from the project itself: a
 * run's own copy only has what is committed, and an accepted skill is not.
 */
export function readImprovedSkills(projectPath: string, dimensions: ImprovementDimension[]): ImprovedSkill[] {
  return dimensions.flatMap(({ name }) => {
    const path = improvedSkillPath(projectPath, name)
    return existsSync(path) ? [{ kind: 'skill' as const, name, content: readFileSync(path, 'utf8') }] : []
  })
}
