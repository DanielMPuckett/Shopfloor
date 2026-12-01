import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { execSync } from 'child_process'

export interface TempProject {
  projectDir: string
  cleanup: () => Promise<void>
}

export async function createTempProject(): Promise<TempProject> {
  const projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shopfloor-test-'))

  // Init git repo
  execSync('git init', { cwd: projectDir, stdio: 'pipe' })
  execSync('git config user.email "test@shopfloor.test"', { cwd: projectDir, stdio: 'pipe' })
  execSync('git config user.name "Shopfloor Test"', { cwd: projectDir, stdio: 'pipe' })

  // Initial commit
  await fs.writeFile(path.join(projectDir, 'README.md'), '# test project\n')
  execSync('git add README.md', { cwd: projectDir, stdio: 'pipe' })
  execSync('git commit -m "initial commit"', { cwd: projectDir, stdio: 'pipe' })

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
gates: {}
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
      await fs.rm(projectDir, { recursive: true, force: true })
    },
  }
}
