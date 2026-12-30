import { readFile } from 'fs/promises'
import { join } from 'path'
import { ensureGraph } from '../../shared/pipeline-graph'
import { secretsOf, type SecretUser } from '../../shared/vault'
import { parseShopfloorYaml } from '../yaml/parser'

/** Every step that names a secret. A project whose file is gone or can't be read has none. */
export async function usersOfSecrets(projects: Array<{ id: string; name: string; path: string }>): Promise<SecretUser[]> {
  const found = await Promise.all(
    projects.map(async ({ id, name, path }) => {
      const text = await readFile(join(path, 'shopfloor.yaml'), 'utf8').catch(() => '')
      const pipelines = Object.entries(parseShopfloorYaml(text).config?.pipelines ?? {})
      return pipelines.flatMap(([pipeline, content]) =>
        ensureGraph(content).nodes.flatMap(({ step }) =>
          [...new Set(Object.values(secretsOf(step)).map(String))].map((ref) => ({ projectId: id, project: name, pipeline, step: step.name, ref }))
        )
      )
    })
  )
  return found.flat()
}
