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
import { appendStep, moveStep, removeStep, replaceStep, withGraph } from '@shared/pipeline-graph'
import { toast } from '@components/ui/Toast'

interface PipelineState {
  ast: PipelineAST | null
  projectPath: string | null
  activePipeline: string
  conflict: PipelineConflict | null

  load: (projectPath: string) => Promise<void>
  setActivePipeline: (name: string) => void
  // False when the steps can't run in that order (see `moveStep`); nothing changes then.
  moveStep: (pipelineName: string, from: number, to: number) => boolean
  addStep: (pipelineName: string, step: PipelineStep) => void
  updateStep: (pipelineName: string, index: number, step: PipelineStep) => void
  deleteStep: (pipelineName: string, index: number) => void
  addPipeline: (name: string) => void
  renamePipeline: (oldName: string, newName: string) => void
  deletePipeline: (name: string) => void
  // Graph-model mutations (M1-09) — go through the exact same
  // AstService.update() write path as every flat-step mutation above (see
  // `pushUpdate`); no second write path for graph data.
  updateGraph: (pipelineName: string, nodes: GraphNode[], edges: Edge[]) => void
  setEntryPoints: (pipelineName: string, entryPoints: EntryPoint[]) => void
  // M2-07: accepting the many-into-one recommendation. Converts one node's
  // step to the M2-08 `'per-item'` kind in place — no edges are touched, see
  // `convertNodeToPerItem`'s own comment for why a new sub-pipeline is
  // created rather than discarding the node's original step.
  convertNodeToPerItem: (pipelineName: string, nodeId: string) => void
  // M2-06: opens a (generated, or blank-fallback) pipeline under a new name
  // in local state only — deliberately does NOT push to AstService/disk the
  // way every mutator above does, so a pipeline generated from a
  // description is "opened unsaved": it's written to disk only once the
  // developer makes some further edit through one of those mutators, same
  // as any other authored change.
  openGeneratedPipeline: (name: string, data: PipelineAST['pipelines'][string]) => void
  resolveConflict: (useVersion: 'disk' | 'ui') => void
  _applyExternalUpdate: (ast: PipelineAST) => void
  _setConflict: (conflict: PipelineConflict) => void
}

function pushUpdate(projectPath: string, ast: PipelineAST): void {
  window.shopfloor.pipeline.update(projectPath, ast).catch((err: unknown) => {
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

  load: async (projectPath) => {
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
    if (get().projectPath !== projectPath) set({ ast: null })
    set({ projectPath, conflict: null })
    const ast = await window.shopfloor.pipeline.load(projectPath)
    if (get().projectPath !== projectPath) return
    set({ ast, activePipeline: ast.activePipeline })
  },

  setActivePipeline: (name) => {
    set({ activePipeline: name })
  },

  moveStep: (pipelineName, from, to) => {
    const { ast, projectPath } = get()
    const moved = ast?.pipelines[pipelineName] != null ? moveStep(ast.pipelines[pipelineName], from, to) : null
    if (ast == null || moved == null) return false
    const next = editPipeline(ast, pipelineName, () => moved)
    if (projectPath != null) pushUpdate(projectPath, next)
    set({ ast: next })
    return true
  },

  addStep: (pipelineName, step) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => appendStep(p, step))
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  updateStep: (pipelineName, index, step) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => replaceStep(p, index, step))
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  deleteStep: (pipelineName, index) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => removeStep(p, index))
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  updateGraph: (pipelineName, nodes, edges) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => ({ ...p, nodes, edges }))
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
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
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  setEntryPoints: (pipelineName, entryPoints) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = editPipeline(state.ast, pipelineName, (p) => ({ ...p, entryPoints }))
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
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
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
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
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return {
        ast,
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
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return {
        ast,
        activePipeline:
          state.activePipeline === name ? (keys[0] ?? 'default') : state.activePipeline
      }
    })
  },

  openGeneratedPipeline: (name, data) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast: PipelineAST = {
        ...state.ast,
        pipelines: { ...state.ast.pipelines, [name]: data }
      }
      // No pushUpdate — see the interface comment above.
      return { ast, activePipeline: name }
    })
  },

  resolveConflict: (useVersion) => {
    const { conflict, projectPath } = get()
    if (conflict == null || projectPath == null) return
    const resolved = useVersion === 'disk' ? conflict.disk : conflict.ui
    void window.shopfloor.pipeline.resolveConflict(projectPath, resolved)
    set({ conflict: null, ast: resolved })
  },

  _applyExternalUpdate: (ast) => {
    set({ ast, conflict: null })
  },

  _setConflict: (conflict) => {
    set({ conflict })
  }
}))
