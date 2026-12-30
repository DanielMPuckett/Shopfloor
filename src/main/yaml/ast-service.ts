import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { isDeepStrictEqual } from 'util'
import { isMap, isSeq, parseDocument, Document, YAMLMap, Scalar, type Node, type YAMLSeq } from 'yaml'
import type { FSWatcher } from 'chokidar'
import type { PipelineAST, PipelineConflict, PipelineData, McpServerDefinition, SaveSourceResult } from '@shared/pipeline-types'
import { hasSharedParts, mergeIntoMap, moveComments } from './merge-into-document'
import { parseShopfloorYaml, parseStep } from './parser'
import { lineAt } from './positions'
import { parseRunSpace, type RunSpaceLimits } from '@shared/run-space'
import { parseToolServers } from '@shared/tool-servers'
import {
  migratePipelineToGraph,
  flattenGraphToSteps,
  decodeNode,
  decodeEdge,
  decodeEntryPoint,
  validateGraphEdges,
  validateGraphRules,
  validateRule
} from '@shared/pipeline-graph'

// ---------------------------------------------------------------------------
// AST extraction
// ---------------------------------------------------------------------------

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
      const nodes = pipelineObj['nodes'].map((n: unknown) => decodeNode(n, parseStep))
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
      const steps = stepsRaw.map((s: unknown) => parseStep(s))
      const { nodes, edges, entryPoints } = migratePipelineToGraph({ steps })
      pipelines[key] = { steps, nodes, edges, entryPoints }
    }
  }

  if (!('default' in pipelines)) {
    pipelines['default'] = { steps: [] }
  }

  const mcpServers = parseToolServers(root['mcp_servers'])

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

/** Turns a pipeline's flat `steps` list into `nodes`, with the text of each step moved along. */
function stepsToNodes(doc: Document, pipelineNode: YAMLMap, nodes: PipelineData['nodes'] = []): void {
  const pair = pipelineNode.items.find((item) => item.key instanceof Scalar && item.key.value === 'steps')
  const steps = pair?.value
  if (pair == null || !isSeq(steps) || steps.items.length === 0 || steps.items.length !== nodes.length) return

  const list = doc.createNode(nodes) as YAMLSeq<YAMLMap>
  list.commentBefore = steps.commentBefore
  list.comment = steps.comment
  list.items.forEach((node, index) => {
    const step = steps.items[index] as Node
    if (!isMap(step)) return
    moveComments(step, node)
    step.commentBefore = null
    step.comment = null
    step.spaceBefore = false
    node.set('step', step)
  })
  ;(pair.key as Scalar).value = 'nodes'
  pair.value = list
}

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

  const before = extractAST(doc).pipelines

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
    const old = before[pipelineName]
    if (old?.nodes == null || hasSharedParts(pipelineNode)) {
      pipelineNode.delete('steps')
      pipelineNode.set('nodes', doc.createNode(nodes))
      pipelineNode.set('edges', doc.createNode(edges))
      pipelineNode.set('entryPoints', doc.createNode(entryPoints))
      continue
    }

    // Only what changed is written, so that comments and layout stay (ADR-003).
    stepsToNodes(doc, pipelineNode, old.nodes)
    pipelineNode.delete('steps')
    const written = (key: 'nodes' | 'edges' | 'entryPoints'): object =>
      pipelineNode?.has(key) === true ? { [key]: old[key] } : {}
    mergeIntoMap(
      doc,
      pipelineNode,
      { ...written('nodes'), ...written('edges'), ...written('entryPoints') },
      { nodes, edges, entryPoints }
    )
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

export type AstEvent =
  | { type: 'updated'; ast: PipelineAST }
  | { type: 'conflict'; conflict: PipelineConflict }

export type AstEventEmitter = (event: AstEvent) => void

export class AstService {
  private doc: Document | null = null
  /** Edits from the app that aren't on disk yet. */
  private pendingAST: PipelineAST | null = null
  /** What someone else wrote to the file while there were edits here. Nothing is written until the person chooses. */
  private conflictingDoc: Document | null = null
  /** The file as this service last read or wrote it, to tell its own writes from other people's. */
  private knownContent: string | null = null
  private writeTimer: ReturnType<typeof setTimeout> | null = null
  private watcher: FSWatcher | null = null
  private watching = false
  private destroyed = false
  private yamlPath: string
  private emitter: AstEventEmitter

  constructor(projectPath: string, emitter: AstEventEmitter) {
    this.yamlPath = join(projectPath, 'shopfloor.yaml')
    this.emitter = emitter
  }

  load(): PipelineAST {
    this.startWatcher()

    this.flush()
    // The builder was closed and opened again before the person chose a version.
    if (this.conflictingDoc != null && this.pendingAST != null) {
      this.emitConflict()
      return this.pendingAST
    }

    let content = ''
    try {
      content = readFileSync(this.yamlPath, 'utf8')
      this.knownContent = content
    } catch {
      content = 'version: 1\nproject:\n  name: Untitled\npipelines:\n  default:\n    steps: []\n'
    }

    this.doc = parseDocument(content, { keepSourceTokens: true })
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
    if (this.conflictingDoc != null) {
      this.emitConflict()
      return
    }
    this.scheduleWrite()
  }

  /** Saves the chosen pipelines, and keeps everything else as it is in the file on disk. */
  resolveConflict(ast: PipelineAST): void {
    if (this.conflictingDoc != null) {
      applyAST(this.conflictingDoc, ast)
      this.doc = this.conflictingDoc
      this.conflictingDoc = null
    } else if (this.doc != null) {
      applyAST(this.doc, ast)
    }
    this.pendingAST = ast
    this.writeNow()
  }

  /** The file as text, with every edit made so far. */
  getSource(): string {
    if (this.doc == null) this.load()
    this.flush()
    return this.knownContent ?? String(this.doc)
  }

  /** Replaces the whole file with text the person edited, if it is valid and nothing else changed it meanwhile. */
  saveSource(before: string, after: string): SaveSourceResult {
    if (this.conflictingDoc != null) return { ok: false, message: 'Choose which version of the file to keep first.' }
    // The file itself, too: the watcher reports an outside edit only a moment later.
    if (this.getSource() !== before || (existsSync(this.yamlPath) && readFileSync(this.yamlPath, 'utf8') !== before)) {
      return { ok: false, message: 'The pipeline changed while you were editing. Copy your text, then reload.' }
    }
    // A step that was already unfinished must not block other edits. The flowchart points it out.
    const known = new Set(parseShopfloorYaml(before).errors.map((e) => e.message))
    const error = parseShopfloorYaml(after).errors.find((e) => !known.has(e.message))
    if (error != null) {
      return { ok: false, message: error.message, line: error.line }
    }

    const doc = parseDocument(after, { keepSourceTokens: true })
    try {
      const ast = extractAST(doc)
      for (const [name, { nodes = [], edges = [] }] of Object.entries(ast.pipelines)) {
        for (const [index, edge] of edges.entries()) {
          try {
            validateGraphEdges(nodes, [edge])
          } catch (err) {
            const line = lineAt(after, doc, ['pipelines', name, 'edges', index])
            return { ok: false, message: err instanceof Error ? err.message : String(err), line }
          }
        }
        for (const [index, node] of nodes.entries()) {
          for (const [ruleIndex, rule] of node.rules.entries()) {
            const [message] = validateRule(rule)
            if (message == null) continue
            return { ok: false, message, line: lineAt(after, doc, ['pipelines', name, 'nodes', index, 'rules', ruleIndex]) }
          }
        }
      }
      writeFileSync(this.yamlPath, after, 'utf8')
      this.knownContent = after
      this.doc = doc
      this.emitter({ type: 'updated', ast })
      return { ok: true }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) }
    }
  }

  /** Adds or changes a tool server, or removes it when there is no definition. */
  setToolServer(name: string, definition: McpServerDefinition | null): Record<string, McpServerDefinition> {
    const ast = this.change((doc) => {
      if (definition == null) {
        doc.deleteIn(['mcp_servers', name])
        if (isMap(doc.get('mcp_servers')) && (doc.get('mcp_servers') as YAMLMap).items.length === 0) doc.delete('mcp_servers')
      } else {
        if (!isMap(doc.get('mcp_servers'))) doc.set('mcp_servers', doc.createNode({}))
        doc.setIn(['mcp_servers', name], doc.createNode(definition))
      }
    })
    return ast.mcpServers ?? {}
  }

  /** Saves the limits of the project's run space. Those that are as usual are only written when they were there before. */
  setRunSpace(limits: RunSpaceLimits): void {
    const usual = parseRunSpace({})
    this.change((doc) => {
      if (!isMap(doc.get('run_space'))) doc.set('run_space', doc.createNode({}))
      const saved = (doc.toJS() as { run_space: Record<string, unknown> }).run_space
      for (const [name, value] of Object.entries(limits)) {
        if (isDeepStrictEqual(value, name in saved ? saved[name] : usual[name as keyof RunSpaceLimits])) continue
        const node = doc.createNode(value)
        if (isSeq(node)) node.flow = true
        doc.setIn(['run_space', name], node)
      }
      if ((doc.get('run_space') as YAMLMap).items.length === 0) doc.delete('run_space')
    })
  }

  /** Changes one part of the file at once, beside the pipelines. */
  private change(edit: (doc: Document) => void): PipelineAST {
    if (this.conflictingDoc != null) throw new Error('Choose which version of the pipelines to keep first.')
    // Also notices what was changed on disk a moment ago
    const before = this.knownContent
    if (this.pendingAST == null) this.load()
    const changedOnDisk = before != null && this.knownContent !== before
    const doc = this.doc ?? new Document({})
    edit(doc)
    this.write(doc)
    const ast = extractAST(doc)
    // Not for this change alone: sent pipelines could arrive after the person's next edit, and undo it.
    if (changedOnDisk) this.emitter({ type: 'updated', ast })
    return ast
  }

  /** Writes edits that are still waiting for the save delay. */
  flush(): void {
    if (this.writeTimer != null) this.writeNow()
  }

  async destroy(): Promise<void> {
    this.destroyed = true
    this.flush()
    if (this.watcher != null) {
      await this.watcher.close()
      this.watcher = null
    }
  }

  private emitConflict(): void {
    if (this.conflictingDoc == null || this.pendingAST == null) return
    this.emitter({ type: 'conflict', conflict: { disk: extractAST(this.conflictingDoc), ui: this.pendingAST } })
  }

  private cancelWrite(): void {
    if (this.writeTimer != null) clearTimeout(this.writeTimer)
    this.writeTimer = null
  }

  private scheduleWrite(): void {
    this.cancelWrite()
    this.writeTimer = setTimeout(() => {
      this.writeNow()
    }, 500)
  }

  private writeNow(): void {
    this.cancelWrite()
    if (this.doc == null) return

    // The watcher reports an outside edit only a moment later, and a save must not write over it
    if (this.pendingAST != null && this.isChangedOutside()) {
      this.onFileChanged()
      return
    }

    try {
      this.write(this.doc)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`Could not save ${this.yamlPath}`, err)
    }
  }

  private isChangedOutside(): boolean {
    try {
      return readFileSync(this.yamlPath, 'utf8') !== this.knownContent
    } catch {
      return false
    }
  }

  private write(doc: Document): void {
    this.cancelWrite()
    const content = String(doc)
    writeFileSync(this.yamlPath, content, 'utf8')
    this.knownContent = content
    this.pendingAST = null
  }

  private startWatcher(): void {
    if (this.watching) return
    this.watching = true
    // chokidar v6 is ESM-only; this main-process module is CJS, so it must
    // be loaded via dynamic import rather than a static `require`.
    void import('chokidar').then(({ watch }) => {
      if (this.destroyed) return
      this.watcher = watch(this.yamlPath, { persistent: false, ignoreInitial: true })
      this.watcher.on('change', () => this.onFileChanged())
    })
  }

  private onFileChanged(): void {
    let content = ''
    try {
      content = readFileSync(this.yamlPath, 'utf8')
    } catch {
      return
    }
    if (content === this.knownContent) return
    this.knownContent = content

    const diskDoc = parseDocument(content, { keepSourceTokens: true })
    if (this.pendingAST != null) {
      this.cancelWrite()
      this.conflictingDoc = diskDoc
      this.emitConflict()
      return
    }

    this.doc = diskDoc
    this.emitter({ type: 'updated', ast: extractAST(diskDoc) })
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

/** Saves edits that are still waiting for the save delay, before the app closes. */
export function flushAstServices(): void {
  for (const svc of registry.values()) svc.flush()
}
