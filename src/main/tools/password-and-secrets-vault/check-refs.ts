import { SECRET_FINDINGS_ENV, type RefFinding } from '../../../shared/vault'
import type { ToolMeasure } from '../../../shared/tools'
import type { RunToolAction } from '../actions'
import { ToolInputError } from '../input-error'

/** Says what the app found: this program can't open the vault. */
export const checkRefs: RunToolAction = () => {
  const given = process.env[SECRET_FINDINGS_ENV]
  if (given == null) throw new ToolInputError('Only the Shopfloor app opens the vault, so this works as a step of a pipeline and not by hand.')
  const findings = JSON.parse(given) as RefFinding[]
  if (findings.length === 0) throw new ToolInputError('Neither the pipeline nor an item names a secret.')

  const measures = findings.map(({ ref, problem, inLog }): ToolMeasure => ({ name: ref, value: problem ?? (inLog ? 'its value is in the log of this run' : 'in the vault, and not in the log'), ok: problem == null && !inLog }))
  const wrong = measures.filter(({ ok }) => ok === false).length
  return {
    passed: wrong === 0,
    summary: wrong === 0 ? `Secrets checked: ${findings.length}` : `Secrets with a problem: ${wrong} of ${findings.length}`,
    measures,
    items: findings.flatMap(({ ref, problem }) => (problem == null ? [{ type: 'secret-ref', value: { name: ref } }] : []))
  }
}
