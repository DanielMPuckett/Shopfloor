import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

const ATTEMPTS = 6
/** Git gives up before it does anything when it can't read its settings. */
const SETTINGS_UNREADABLE = 'error occurred while reading the configuration files'

/**
 * Runs git in a project and returns what it printed. On Windows, git can't read
 * a project's settings at the moment another git replaces them, which happens
 * each time a run's branch is deleted, so it is asked again shortly after.
 */
export async function git(projectPath: string, ...args: string[]): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await execFileAsync('git', ['-C', projectPath, ...args], { maxBuffer: 64 * 1024 * 1024 })).stdout
    } catch (err) {
      const unreadable = String((err as { stderr?: unknown }).stderr).includes(SETTINGS_UNREADABLE)
      if (!unreadable || attempt === ATTEMPTS) throw err
      await new Promise((resolve) => setTimeout(resolve, attempt * 50))
    }
  }
}
