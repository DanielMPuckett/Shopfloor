import type { SnapshotInfo } from '../../../shared/run-space'
import type { ToolMeasure } from '../../../shared/tools'
import { readLimits } from '../../run-space/limits'
import { deleteSnapshot, listSnapshots, restoreSnapshot, saveSnapshot } from '../../run-space/snapshots'
import type { RunToolAction } from '../actions'

const named = (options: Parameters<RunToolAction>[0]['options']): string => String(options['name'])
const describe = ({ name, at, files, bytes }: SnapshotInfo): ToolMeasure => ({ name, value: `${at}, ${files} files, ${Math.ceil(bytes / 1024 ** 2)} MB` })

/** Only Windows needs this: it adds an account and firewall rules, which it asks the person to allow. */
export const setUp: RunToolAction = async () => {
  if (process.platform !== 'win32') return { passed: true, summary: 'Nothing to set up on this system' }
  await (await import('../../run-space/windows')).setUpWindows()
  return { passed: true, summary: 'Set up. Commands can now run in an isolated run space' }
}

export const save: RunToolAction = async ({ options, cwd }) => {
  const info = await saveSnapshot({ cwd, limits: readLimits(cwd) }, named(options))
  return { passed: true, summary: `Saved the snapshot "${info.name}"`, measures: [describe(info)] }
}

export const list: RunToolAction = async ({ cwd }) => {
  const all = await listSnapshots(cwd)
  return { passed: true, summary: all.length === 0 ? 'There are no snapshots yet' : `Snapshots: ${all.length}`, measures: all.map(describe) }
}

export const restore: RunToolAction = async ({ options, cwd }) => {
  const { deleted, restored } = await restoreSnapshot({ cwd, limits: readLimits(cwd) }, named(options))
  return {
    passed: true,
    summary: deleted.length + restored.length === 0 ? 'Nothing had changed since the snapshot' : `Back to the snapshot "${named(options)}"`,
    measures: [{ name: 'Deleted, because they were new', value: deleted.length }, { name: 'Put back as they were', value: restored.length }]
  }
}

export const remove: RunToolAction = async ({ options, cwd }) => {
  await deleteSnapshot(cwd, named(options))
  return { passed: true, summary: `Deleted the snapshot "${named(options)}"` }
}
