import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { parseDocument, Document, YAMLMap, YAMLSeq, Scalar } from 'yaml'
import type { FSWatcher } from 'chokidar'
import type { PipelineAST, PipelineStep, PipelineData, McpServerDefinition } from '@shared/pipeline-types'
import {
  migratePipelineToGraph,
  flattenGraphToSteps,
  decodeNode,
  decodeEdge,
  decodeEntryPoint,
  validateGraphEdges,
  validateGraphRules
} from '@shared/pipeline-graph'

// ---------------------------------------------------------------------------
// AST extraction helpers
// ---------------------------------------------------------------------------

function stepToPlain(node: unknown): PipelineStep {
  if (node == null || typeof node !== 'object') {
    return { type: 'unknown', name: '<invalid>' }
  }

  const getStr = (key: string): string => {
    if (node instanceof YAMLMap) {
      const val = node.get(key)
      return typeof val === 'string' ? val : ''
    }
    const obj = node as Record<string, unknown>
    return typeof obj[key] === 'string' ? (obj[key]) : ''
  }

  const getBool = (key: string): boolean => {
    if (node instanceof YAMLMap) {
      return node.get(key) === true
    }
    const obj = node as Record<string, unknown>
    return obj[key] === true
  }

  const getStrArray = (key: string): string[] | undefined => {
    const val = node instanceof YAMLMap ? node.get(key) : (node as Record<string, unknown>)[key]
    if (!(val instanceof YAMLSeq) && !Array.isArray(val)) return undefined
    const items = val instanceof YAMLSeq ? val.items : val
    const strs = items.filter((v: unknown): v is string => typeof v === 'string')
    return strs.length > 0 ? strs : undefined
  }

  const type = getStr('type')
  const name = getStr('name')

  switch (type) {
    case 'invoke-model': {
      const mcpServers = getStrArray('mcp_servers')
      return {
        type,
        name,
        model: getStr('model'),
        ...(getStr('system_prompt') ? { system_prompt: getStr('system_prompt') } : {}),
        ...(getBool('cache_output') ? { cache_output: true } : {}),
        ...(mcpServers ? { mcp_servers: mcpServers } : {})
      }
    }
    case 'run-shell': {
      const touchesFiles = getStrArray('touches_files')
      return { type, name, command: getStr('command'), ...(touchesFiles ? { touches_files: touchesFiles } : {}) }
    }
    case 'run-tests':
      return { type, name, ...(getStr('command') ? { command: getStr('command') } : {}) }
    case 'human-gate':
      return {
        type,
        name,
        ...(getStr('prompt') ? { prompt: getStr('prompt') } : {}),
        ...(getStr('approve_label') ? { approve_label: getStr('approve_label') } : {}),
        ...(getStr('reject_label') ? { reject_label: getStr('reject_label') } : {})
      }
    case 'if-grade-below':
      return {
        type,
        name,
        dimension: getStr('dimension'),
        threshold: getStr('threshold'),
        ...(getStr('then_pipeline') ? { then_pipeline: getStr('then_pipeline') } : {}),
        ...(getStr('else_pipeline') ? { else_pipeline: getStr('else_pipeline') } : {})
      }
    case 'custom': {
      const getNum = (key: string): number | undefined => {
        const val = node instanceof YAMLMap ? node.get(key) : (node as Record<string, unknown>)[key]
        return typeof val === 'number' ? val : undefined
      }
      const inputs = getStrArray('inputs')
      const outputs = getStrArray('outputs')
      const touchesFiles = getStrArray('touches_files')
      const timeout = getNum('timeout')
      return {
        type,
        name,
        exec: getStr('exec'),
        ...(inputs ? { inputs } : {}),
        ...(outputs ? { outputs } : {}),
        ...(touchesFiles ? { touches_files: touchesFiles } : {}),
        ...(timeout !== undefined ? { timeout } : {}),
        ...(getBool('continue_on_error') ? { continue_on_error: true } : {})
      }
    }
    default:
      return { type, name }
  }
}

function extractAST(doc: Document): PipelineAST {
  const root = doc.toJS() as Record<string, unknown> | null ?? {}

  const projectRaw = root['project']
  const projectName =
    projectRaw != null && typeof projectRaw === 'object'
      ? String((projectRaw as Record<string, unknown>)['name'] ?? '')
      : ''

  const pipelinesRaw =
    root['pipelines'] != null && typeof root['pipelines'] === 'object'
      ? (root['pipelines'] as Record<string, unknown>)
      : {}

  const pipelines: Record<string, PipelineData> = {}
  for (const [key, val] of Object.entries(pipelinesRaw)) {
    const pipelineObj =
      val != null && typeof val === 'object' ? (val as Record<string, unknown>) : {}

    if (Array.isArray(pipelineObj['nodes'])) {
      // Already graph-shaped on disk — decode directly, no migration needed.
      const nodes = pipelineObj['nodes'].map((n: unknown) => decodeNode(n, stepToPlain))
      const edges = Array.isArray(pipelineObj['edges']) ? pipelineObj['edges'].map((e: unknown) => decodeEdge(e)) : []
      const entryPoints = Array.isArray(pipelineObj['entryPoints'])
        ? pipelineObj['entryPoints'].map((e: unknown) => decodeEntryPoint(e))
        : []
      pipelines[key] = { steps: flattenGraphToSteps(nodes), nodes, edges, entryPoints }
    } else {
      // Old flat shape — auto-migrate to a graph on load (M1-02). `steps`
      // stays populated too, so the pre-existing flat-step builder UI keeps
      // working against it unchanged.
      const stepsRaw = Array.isArray(pipelineObj['steps']) ? pipelineObj['steps'] : []
      const steps = stepsRaw.map((s: unknown) => stepToPlain(s))
      const { nodes, edges, entryPoints } = migratePipelineToGraph({ steps })
      pipelines[key] = { steps, nodes, edges, entryPoints }
    }
  }

  if (!('default' in pipelines)) {
    pipelines['default'] = { steps: [] }
  }

  const mcpServersRaw =
    root['mcp_servers'] != null && typeof root['mcp_servers'] === 'object'
      ? (root['mcp_servers'] as Record<string, unknown>)
      : {}
  const mcpServers: Record<string, McpServerDefinition> = {}
  for (const [name, val] of Object.entries(mcpServersRaw)) {
    if (val == null || typeof val !== 'object') continue
    const def = val as Record<string, unknown>
    if (typeof def['command'] !== 'string') continue
    mcpServers[name] = {
      command: def['command'],
      ...(Array.isArray(def['args']) ? { args: def['args'].filter((a): a is string => typeof a === 'string') } : {})
    }
  }

  return {
    projectName,
    pipelines,
    activePipeline: 'default',
    ...(Object.keys(mcpServers).length > 0 ? { mcpServers } : {})
  }
}

// ---------------------------------------------------------------------------
// Mutation helpers — apply UI changes back to the yaml.Document
// ---------------------------------------------------------------------------

function applyAST(doc: Document, ast: PipelineAST): void {
  const root = doc.contents as YAMLMap | null
  if (root == null) return

  // Resolve + validate every pipeline's graph *before* mutating the document
  // at all, so an invalid edit (incompatible port types, an invalid rule) is
  // refused atomically rather than partially applied.
  const resolved = Object.entries(ast.pipelines).map(([pipelineName, pipelineData]) => {
    const { nodes, edges, entryPoints } =
      pipelineData.nodes != null
        ? { nodes: pipelineData.nodes, edges: pipelineData.edges ?? [], entryPoints: pipelineData.entryPoints ?? [] }
        : migratePipelineToGraph({ steps: pipelineData.steps })

    // Data-layer validation, refused at edit time: incompatible port types
    // on an edge, or a rule that fails its own invariants (e.g. a loop rule
    // with no iteration limit).
    validateGraphEdges(nodes, edges)
    const ruleErrors = validateGraphRules(nodes)
    if (ruleErrors.length > 0) {
      throw new Error(`Invalid rule(s) in pipeline "${pipelineName}": ${ruleErrors.join('; ')}`)
    }

    return { pipelineName, nodes, edges, entryPoints }
  })

  let pipelinesNode = root.get('pipelines', true) as unknown as YAMLMap | null
  if (!(pipelinesNode instanceof YAMLMap)) {
    pipelinesNode = doc.createNode({})
    root.set('pipelines', pipelinesNode)
  }

  for (const { pipelineName, nodes, edges, entryPoints } of resolved) {
    let pipelineNode = pipelinesNode.get(pipelineName, true) as unknown as YAMLMap | null
    if (!(pipelineNode instanceof YAMLMap)) {
      pipelineNode = doc.createNode({})
      pipelinesNode.set(pipelineName, pipelineNode)
    }

    // Always write graph-shaped YAML (nodes/edges/entryPoints), migrating
    // from `steps` first if the in-memory AST hasn't been migrated yet —
    // this is what makes saving a flat pipeline produce valid graph YAML.
    pipelineNode.delete('steps')
    pipelineNode.set('nodes', doc.createNode(nodes))
    pipelineNode.set('edges', doc.createNode(edges))
    pipelineNode.set('entryPoints', doc.createNode(entryPoints))
  }

  // Remove pipelines deleted from the AST
  if (pipelinesNode instanceof YAMLMap) {
    const toDelete: Scalar[] = []
    for (const item of pipelinesNode.items) {
      const key = item.key instanceof Scalar ? item.key : null
      if (key != null && typeof key.value === 'string' && !(key.value in ast.pipelines)) {
        toDelete.push(key)
      }
    }
    for (const key of toDelete) {
      pipelinesNode.delete(key.value)
    }
  }
}

// ---------------------------------------------------------------------------
// AstService class
// ---------------------------------------------------------------------------

export type AstEventEmitter = (event: 'updated' | 'conflict', payload: unknown) => void

export class AstService {
  private doc: Document | null = null
  private pendingAST: PipelineAST | null = null
  private writeTimer: ReturnType<typeof setTimeout> | null = null
  private watcher: FSWatcher | null = null
  private yamlPath: string
  private emitter: AstEventEmitter

  constructor(projectPath: string, emitter: AstEventEmitter) {
    this.yamlPath = join(projectPath, 'shopfloor.yaml')
    this.emitter = emitter
  }

  load(): PipelineAST {
    let content = ''
    try {
      content = readFileSync(this.yamlPath, 'utf8')
    } catch {
      content = 'version: 1\nproject:\n  name: Untitled\npipelines:\n  default:\n    steps: []\n'
    }

    this.doc = parseDocument(content, { keepSourceTokens: true })
    this.startWatcher()
    return extractAST(this.doc)
  }

  update(ast: PipelineAST): void {
    // applyAST validates before mutating anything (incompatible port types,
    // an invalid rule) — if it throws, the edit is refused and neither the
    // document nor `pendingAST` is touched.
    if (this.doc != null) {
      applyAST(this.doc, ast)
    }
    this.pendingAST = ast
    this.scheduleWrite()
  }

  resolveConflict(ast: PipelineAST): void {
    if (this.doc != null) {
      applyAST(this.doc, ast)
    }
    this.writeNow()
  }

  async destroy(): Promise<void> {
    if (this.writeTimer != null) {
      clearTimeout(this.writeTimer)
      this.writeTimer = null
      // Flush any pending write before destroying
      this.writeNow()
    }
    if (this.watcher != null) {
      await this.watcher.close()
      this.watcher = null
    }
  }

  private scheduleWrite(): void {
    if (this.writeTimer != null) clearTimeout(this.writeTimer)
    this.writeTimer = setTimeout(() => {
      this.writeNow()
    }, 500)
  }

  private writeNow(): void {
    if (this.writeTimer != null) {
      clearTimeout(this.writeTimer)
      this.writeTimer = null
    }
    if (this.doc == null) return

    this._ignoreNextChange = true
    try {
      writeFileSync(this.yamlPath, String(this.doc), 'utf8')
    } catch {
      this._ignoreNextChange = false
    }
  }

  private _ignoreNextChange = false

  private startWatcher(): void {
    // chokidar v6 is ESM-only; this main-process module is CJS, so it must
    // be loaded via dynamic import rather than a static `require`.
    void import('chokidar').then(({ watch }) => {
      this.watcher = watch(this.yamlPath, { persistent: false, ignoreInitial: true })
      this.watcher.on('change', () => {
        if (this._ignoreNextChange) {
          this._ignoreNextChange = false
          return
        }

        let newContent = ''
        try {
          newContent = readFileSync(this.yamlPath, 'utf8')
        } catch {
          return
        }

        const newDoc = parseDocument(newContent, { keepSourceTokens: true })
        const diskAST = extractAST(newDoc)

        if (this.pendingAST != null) {
          this.emitter('conflict', { disk: diskAST, ui: this.pendingAST })
          return
        }

        this.doc = newDoc
        this.emitter('updated', diskAST)
      })
    })
  }
}

// ---------------------------------------------------------------------------
// Per-project service registry
// ---------------------------------------------------------------------------

const registry = new Map<string, AstService>()

export function getAstService(projectPath: string, emitter: AstEventEmitter): AstService {
  if (!registry.has(projectPath)) {
    registry.set(projectPath, new AstService(projectPath, emitter))
  }
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  return registry.get(projectPath)!
}

export function destroyAstService(projectPath: string): void {
  const svc = registry.get(projectPath)
  if (svc != null) {
    void svc.destroy()
    registry.delete(projectPath)
  }
}
