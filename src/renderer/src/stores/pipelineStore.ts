import { create } from 'zustand'
import type { PipelineAST, PipelineStep, GraphNode, Edge, EntryPoint, PerItemStep } from '@shared/pipeline-types'

interface PipelineState {
  ast: PipelineAST | null
  projectPath: string | null
  activePipeline: string
  conflict: { disk: PipelineAST; ui: PipelineAST } | null

  load: (projectPath: string) => Promise<void>
  setActivePipeline: (name: string) => void
  reorderSteps: (pipelineName: string, steps: PipelineStep[]) => void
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
  _setConflict: (conflict: { disk: PipelineAST; ui: PipelineAST }) => void
}

function pushUpdate(projectPath: string, ast: PipelineAST): void {
  void window.shopfloor.pipeline.update(projectPath, ast)
}

/**
 * Every pipeline mutation below writes through this helper rather than
 * constructing `{ steps }` (or `{ nodes, edges }`) inline, so that editing a
 * pipeline's flat step list never silently drops its graph data (nodes,
 * edges, entryPoints) and vice versa — AstService.update()/applyAST migrates
 * from `steps` whenever `nodes` is absent, so losing `nodes` here would have
 * quietly reset any authored graph structure (rules, custom ports, entry
 * points, the join shape) back to the single-chain migration default.
 */
function mergePipelineData(
  ast: PipelineAST,
  pipelineName: string,
  patch: Partial<PipelineAST['pipelines'][string]>
): PipelineAST {
  const existing = ast.pipelines[pipelineName]
  return {
    ...ast,
    pipelines: {
      ...ast.pipelines,
      [pipelineName]: { ...existing, ...patch }
    }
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

export const usePipelineStore = create<PipelineState>((set, get) => ({
  ast: null,
  projectPath: null,
  activePipeline: 'default',
  conflict: null,

  load: async (projectPath) => {
    const ast = await window.shopfloor.pipeline.load(projectPath)
    set({ ast, projectPath, activePipeline: ast.activePipeline })

    const unsubUpdated = window.shopfloor.pipeline.onUpdated((updatedAst) => {
      get()._applyExternalUpdate(updatedAst)
    })
    const unsubConflict = window.shopfloor.pipeline.onConflict((conflict) => {
      get()._setConflict(conflict)
    })

    // Store cleanup refs on window for now — no lifecycle needed in Storybook
    ;(
      window as Window & {
        _pipelineUnsub?: () => void
      }
    )._pipelineUnsub = () => {
      unsubUpdated()
      unsubConflict()
    }
  },

  setActivePipeline: (name) => {
    set({ activePipeline: name })
  },

  reorderSteps: (pipelineName, steps) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = mergePipelineData(state.ast, pipelineName, { steps })
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  addStep: (pipelineName, step) => {
    set((state) => {
      if (state.ast == null) return {}
      const existing = state.ast.pipelines[pipelineName]?.steps ?? []
      const ast = mergePipelineData(state.ast, pipelineName, { steps: [...existing, step] })
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  updateStep: (pipelineName, index, step) => {
    set((state) => {
      if (state.ast == null) return {}
      const existing = state.ast.pipelines[pipelineName]?.steps ?? []
      const steps = existing.map((s, i) => (i === index ? step : s))
      const ast = mergePipelineData(state.ast, pipelineName, { steps })
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  deleteStep: (pipelineName, index) => {
    set((state) => {
      if (state.ast == null) return {}
      const existing = state.ast.pipelines[pipelineName]?.steps ?? []
      const steps = existing.filter((_, i) => i !== index)
      const ast = mergePipelineData(state.ast, pipelineName, { steps })
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  updateGraph: (pipelineName, nodes, edges) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = mergePipelineData(state.ast, pipelineName, { nodes, edges })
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

      // Two pipelines change: the node's own (via mergePipelineData, so
      // `edges`/`entryPoints` on it are never dropped) and the brand-new
      // sub-pipeline wrapping the original step — added directly since
      // mergePipelineData only patches one pipeline entry at a time.
      const withConvertedNode = mergePipelineData(state.ast, pipelineName, { nodes })
      const ast: PipelineAST = {
        ...withConvertedNode,
        pipelines: {
          ...withConvertedNode.pipelines,
          [subPipelineName]: { steps: [originalStep] }
        }
      }
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  setEntryPoints: (pipelineName, entryPoints) => {
    set((state) => {
      if (state.ast == null) return {}
      const ast = mergePipelineData(state.ast, pipelineName, { entryPoints })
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
          [name]: {
            steps: [
              { type: 'invoke-model', name: 'implement', model: 'anthropic/claude-sonnet-5-5' },
              { type: 'run-tests', name: 'verify' }
            ]
          }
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
