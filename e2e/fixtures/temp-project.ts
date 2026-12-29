import { realpathSync } from 'fs'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { execSync } from 'child_process'

export interface TempProject {
  projectDir: string
  cleanup: () => Promise<void>
}

export async function createTempProject(): Promise<TempProject> {
  // `native` turns Windows' short names, such as RUNNER~1, into the full ones.
  // Claude Code wants a person's approval for every path with a short name.
  const projectDir = realpathSync.native(await fs.mkdtemp(path.join(os.tmpdir(), 'shopfloor-test-')))

  // Init git repo
  execSync('git init', { cwd: projectDir, stdio: 'pipe' })
  execSync('git config user.email "test@shopfloor.test"', { cwd: projectDir, stdio: 'pipe' })
  execSync('git config user.name "Shopfloor Test"', { cwd: projectDir, stdio: 'pipe' })

  // Initial commit
  await fs.writeFile(path.join(projectDir, 'README.md'), '# test project\n')
  execSync('git add README.md', { cwd: projectDir, stdio: 'pipe' })
  execSync('git commit -m "initial commit"', { cwd: projectDir, stdio: 'pipe' })

  // Local bare repository as `origin`, so branch output has somewhere to push
  const originDir = `${projectDir}-origin.git`
  execSync(`git init --bare "${originDir}"`, { stdio: 'pipe' })
  execSync(`git remote add origin "${originDir}"`, { cwd: projectDir, stdio: 'pipe' })

  // Write shopfloor.yaml
  const yaml = `version: 1
project:
  name: test-project
  max_worktrees: 1
  output:
    mode: branch
pipelines:
  default:
    steps:
      - type: invoke-model
        name: generate
        model: ollama/tinyllama
      - type: run-shell
        name: verify
        command: echo "done"
environment: {}
improvement_loop:
  triggers:
    manual: true
integrations: {}
`
  await fs.writeFile(path.join(projectDir, 'shopfloor.yaml'), yaml)

  return {
    projectDir,
    cleanup: async () => {
      const options = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }
      await fs.rm(projectDir, options)
      await fs.rm(originDir, options)
    },
  }
}
