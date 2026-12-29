import { create } from 'zustand'
import type {
  PipelineAST,
  PipelineConflict,
  PipelineData,
  PipelineStep,
  GraphNode,
  Edge,
  EntryPoint,
  PerItemStep
} from '@shared/pipeline-types'
import { insertStep, removeEdge, removeStep, replaceStep, withGraph, type StepPlacement } from '@shared/pipeline-graph'
import { toast } from '@components/ui/Toast'

interface PipelineState {
  ast: PipelineAST | null
  projectPath: string | null
  activePipeline: string
  conflict: PipelineConflict | null

  /** Opens `pipelineName`, or stays on the pipeline that was open in this project. */
  load: (projectPath: string, pipelineName?: string) => Promise<void>
  setActivePipeline: (name: string) => void
  /** Returns the new step's node id. */
  addStep: (pipelineName: string, step: PipelineStep, placement?: StepPlacement) => string | null
  updateStep: (pipelineName: string, nodeId: string, step: PipelineStep) => void
  deleteStep: (pipelineName: string, nodeId: string) => void
  deleteEdge: (pipelineName: string, edgeId: string) => void
  addPipeline: (name: string) => void
  renamePipeline: (oldName: string, newName: string) => void
  deletePipeline: (name: string) => void
  /** Puts a deleted pipeline back. */
  restorePipeline: (name: string, data: PipelineAST['pipelines'][string]) => void
  // Graph-model mutations (M1-09) — go through the exact same
  // AstService.update() write path as every flat-step mutation above (see
  // `save`); no second write path for graph data.
  updateGraph: (pipelineName: string, nodes: GraphNode[], edges: Edge[]) => void
  setEntryPoints: (pipelineName: string, entryPoints: EntryPoint[]) => void
  // M2-07: accepting the many-into-one recommendation. Converts one node's
  // step to the M2-08 `'per-item'` kind in place — no edges are touched, see
  // `convertNodeToPerItem`'s own comment for why a new sub-pipeline is
  // created rather than discarding the node's original step.
  convertNodeToPerItem: (pipelineName: string, nodeId: string) => void
  /** A generated pipeline that isn't saved until the person keeps it. */
  draft: string | null
  openGeneratedPipeline: (name: string, data: PipelineAST['pipelines'][string]) => void
  keepDraft: () => void
  resolveConflict: (useVersion: 'disk' | 'ui') => void
  /** Shows the tool servers that were just saved, and leaves the pipelines as they are. */
  setToolServers: (servers: NonNullable<PipelineAST['mcpServers']>) => void
  _applyExternalUpdate: (ast: PipelineAST) => void
  _setConflict: (conflict: PipelineConflict) => void
}

function withoutDraft(ast: PipelineAST, draft: string | null): PipelineAST {
  if (draft == null) return ast
  const pipelines = { ...ast.pipelines }
  delete pipelines[draft]
  return { ...ast, pipelines }
}

function save({ projectPath, draft }: Pick<PipelineState, 'projectPath' | 'draft'>, ast: PipelineAST): void {
  if (projectPath == null) return
  window.shopfloor.pipeline.update(projectPath, withoutDraft(ast, draft)).catch((err: unknown) => {
    toast.error(`Your change to the pipeline wasn't saved: ${err instanceof Error ? err.message : String(err)}`)
  })
}

/**
 * Every pipeline mutation below changes the graph, because AstService saves and
 * the engine runs the graph. `steps` is only the graph's nodes as a list, so it
 * is derived here and never edited on its own: an edit to `steps` alone would
 * show on screen and be lost on save.
 */
function editPipeline(
  ast: PipelineAST,
  pipelineName: string,
  edit: (pipeline: PipelineData) => PipelineData
): PipelineAST {
  const existing = withGraph(ast.pipelines[pipelineName] ?? { steps: [] })
  return {
    ...ast,
    pipelines: { ...ast.pipelines, [pipelineName]: withGraph(edit(existing)) }
  }
}

// M2-07: a human-readable, collision-free name for the sub-pipeline created
// when a node is converted to 'per-item' — see `convertNodeToPerItem`.
function slugify(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'node'
}

function uniqueSubPipelineName(
  pipelines: PipelineAST['pipelines'],
  pipelineName: string,
  nodeName: string
): string {
  const base = `${pipelineName}-${slugify(nodeName)}-per-item`
  if (!(base in pipelines)) return base
  let i = 2
  while (`${base}-${i}` in pipelines) i++
  return `${base}-${i}`
}

// Ends the current project's file events. Only one project's pipelines are open at a time.
let unsubscribe: (() => void) | null = null

export const usePipelineStore = create<PipelineState>((set, get) => ({
  ast: null,
  projectPath: null,
  activePipeline: 'default',
  conflict: null,
  draft: null,

  load: async (projectPath, pipelineName) => {
    unsubscribe?.()
    // Subscribed before loading, because loading repeats a conflict that was never settled.
    const unsubUpdated = window.shopfloor.pipeline.onUpdated((path, ast) => {
      if (path === projectPath) get()._applyExternalUpdate(ast)
    })
    const unsubConflict = window.shopfloor.pipeline.onConflict((path, conflict) => {
      if (path === projectPath) get()._setConflict(conflict)
    })
    unsubscribe = () => {
      unsubUpdated()
      unsubConflict()
    }

    // Another project's pipelines must not stay on screen, where an edit would save them into this one.
    const wanted = pipelineName ?? (get().projectPath === projectPath ? get().activePipeline : null)
    if (get().projectPath !== projectPath) set({ ast: null })
    set({ projectPath, conflict: null, draft: null })
    const ast = await window.shopfloor.pipeline.load(projectPath)
    if (get().projectPath !== projectPath) return
    set({ ast, activePipeline: wanted != null && ast.pipelines[wanted] != null ? wanted : ast.activePipeline })
  },

  setActivePipeline: (name) => {
    set({ activePipeline: name })
  },

  addStep: (pipelineName, step, placement) => {
    const { ast } = get()
    if (ast == null) return null
    const added = insertStep(ast.pipelines[pipelineName] ?? { steps: [] }, step, placement)
    const next = editPipeline(ast, pipelineName, () => added.pipeline)
    save(get(), next)
    set({ ast: next })
    return added.nodeId
  },

  updateStep: (pipelineName, nodeId, step) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => replaceStep(p, nodeId, step))
      save(state, ast)
      return { ast }
    })
  },

  deleteStep: (pipelineName, nodeId) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => removeStep(p, nodeId))
      save(state, ast)
      return { ast }
    })
  },

  deleteEdge: (pipelineName, edgeId) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => removeEdge(p, edgeId))
      save(state, ast)
      return { ast }
    })
  },

  updateGraph: (pipelineName, nodes, edges) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => ({ ...p, nodes, edges }))
      save(state, ast)
      return { ast }
    })
  },

  // M2-07 accept action. Converting a node's kind doesn't touch any edges
  // (AC: "accepting it converts that node into a working per-item node" —
  // the graph's wiring is exactly what made the recommendation fire in the
  // first place, so it must survive conversion unchanged). The node's
  // *original* step is preserved, not discarded: it becomes the single step
  // of a brand-new sub-pipeline, and the node's step is replaced with a
  // PerItemStep pointing at it — so the node keeps doing the same work, now
  // dispatched once per item instead of once for the whole batch, rather
  // than silently losing its configuration (model, prompt, command, etc).
  // `waitForAll: true` is the chosen default (not the ticket's call, ours —
  // see the implementation summary): it's the closer match to the node's
  // pre-conversion behavior, where nothing downstream ever saw this node's
  // output until its one run had fully completed.
  convertNodeToPerItem: (pipelineName, nodeId) => {
    set((state) => {
      if (state.ast == null) return {}
      const pipeline = state.ast.pipelines[pipelineName]
      const existingNodes = pipeline?.nodes
      if (existingNodes == null) return {}
      const node = existingNodes.find((n) => n.id === nodeId)
      if (node == null || node.step.type === 'per-item') return {}

      const subPipelineName = uniqueSubPipelineName(state.ast.pipelines, pipelineName, node.name)
      const originalStep = node.step
      // Not every PipelineStep variant carries `continue_on_error` (e.g.
      // IfGradeBelowStep doesn't), so it's read through a narrow cast rather
      // than direct property access on the step union.
      const originalContinueOnError = (originalStep as { continue_on_error?: boolean }).continue_on_error
      const perItemStep: PerItemStep = {
        type: 'per-item',
        name: originalStep.name,
        subPipelineName,
        waitForAll: true,
        ...(originalContinueOnError != null ? { continue_on_error: originalContinueOnError } : {})
      }
      const nodes = existingNodes.map((n) => (n.id === nodeId ? { ...n, step: perItemStep } : n))

      // Two pipelines change: the node's own and the brand-new sub-pipeline
      // wrapping the original step.
      const withConvertedNode = editPipeline(state.ast, pipelineName, (p) => ({ ...p, nodes }))
      const ast: PipelineAST = {
        ...withConvertedNode,
        pipelines: {
          ...withConvertedNode.pipelines,
          [subPipelineName]: withGraph({ steps: [originalStep] })
        }
      }
      save(state, ast)
      return { ast }
    })
  },

  setEntryPoints: (pipelineName, entryPoints) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => ({ ...p, entryPoints }))
      save(state, ast)
      return { ast }
    })
  },

  addPipeline: (name) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast: PipelineAST = {
        ...state.ast,
        pipelines: {
          ...state.ast.pipelines,
          [name]: withGraph({
            steps: [
              { type: 'invoke-model', name: 'implement', model: 'anthropic/claude-sonnet-5-5' },
              { type: 'run-tests', name: 'verify' }
            ]
          })
        }
      }
      save(state, ast)
      return { ast, activePipeline: name }
    })
  },

  renamePipeline: (oldName, newName) => {
    set((state) => {
      if (state.ast == null) return {}
      const pipelines: PipelineAST['pipelines'] = {}
      for (const [k, v] of Object.entries(state.ast.pipelines)) {
        pipelines[k === oldName ? newName : k] = v
      }
      const ast: PipelineAST = { ...state.ast, pipelines }
      const draft = state.draft === oldName ? newName : state.draft
      save({ ...state, draft }, ast)
      return {
        ast,
        draft,
        activePipeline: state.activePipeline === oldName ? newName : state.activePipeline
      }
    })
  },

  deletePipeline: (name) => {
    set((state) => {
      if (state.ast == null) return {}
      const pipelines = { ...state.ast.pipelines }
      delete pipelines[name]
      const ast: PipelineAST = { ...state.ast, pipelines }
      const keys = Object.keys(pipelines)
      save(state, ast)
      return {
        ast,
        draft: state.draft === name ? null : state.draft,
        activePipeline:
          state.activePipeline === name ? (keys[0] ?? 'default') : state.activePipeline
      }
    })
  },

  restorePipeline: (name, data) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast: PipelineAST = { ...state.ast, pipelines: { ...state.ast.pipelines, [name]: data } }
      save(state, ast)
      return { ast, activePipeline: name }
    })
  },

  openGeneratedPipeline: (name, data) => {
    set((state) => {
      if (state.ast == null) return {}
      // Only one draft at a time: an earlier one that wasn't kept is dropped.
      const kept = withoutDraft(state.ast, state.draft)
      return {
        ast: { ...kept, pipelines: { ...kept.pipelines, [name]: withGraph(data) } },
        activePipeline: name,
        draft: name
      }
    })
  },

  keepDraft: () => {
    const { ast } = get()
    set({ draft: null })
    if (ast != null) save(get(), ast)
  },

  resolveConflict: (useVersion) => {
    const { conflict, projectPath } = get()
    if (conflict == null || projectPath == null) return
    const resolved = useVersion === 'disk' ? conflict.disk : conflict.ui
    void window.shopfloor.pipeline.resolveConflict(projectPath, resolved)
    set({ conflict: null })
    get()._applyExternalUpdate(resolved)
  },

  setToolServers: (mcpServers) => {
    set(({ ast }) => (ast == null ? {} : { ast: { ...ast, mcpServers } }))
  },

  _applyExternalUpdate: (ast) => {
    set((state) => {
      const { draft, activePipeline } = state
      const drafted = draft != null ? state.ast?.pipelines[draft] : undefined
      const pipelines =
        draft != null && drafted != null ? { ...ast.pipelines, [draft]: drafted } : ast.pipelines
      return {
        ast: { ...ast, pipelines },
        activePipeline: activePipeline in pipelines ? activePipeline : ast.activePipeline,
        conflict: null
      }
    })
  },

  _setConflict: (conflict) => {
    set({ conflict })
  }
}))
