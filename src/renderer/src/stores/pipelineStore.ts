import { create } from 'zustand'
import type { PipelineAST, PipelineStep } from '@shared/pipeline-types'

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
  resolveConflict: (useVersion: 'disk' | 'ui') => void
  _applyExternalUpdate: (ast: PipelineAST) => void
  _setConflict: (conflict: { disk: PipelineAST; ui: PipelineAST }) => void
}

function pushUpdate(projectPath: string, ast: PipelineAST): void {
  void window.shopfloor.pipeline.update(projectPath, ast)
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
      const ast: PipelineAST = {
        ...state.ast,
        pipelines: {
          ...state.ast.pipelines,
          [pipelineName]: { steps }
        }
      }
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  addStep: (pipelineName, step) => {
    set((state) => {
      if (state.ast == null) return {}
      const existing = state.ast.pipelines[pipelineName]?.steps ?? []
      const ast: PipelineAST = {
        ...state.ast,
        pipelines: {
          ...state.ast.pipelines,
          [pipelineName]: { steps: [...existing, step] }
        }
      }
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  updateStep: (pipelineName, index, step) => {
    set((state) => {
      if (state.ast == null) return {}
      const existing = state.ast.pipelines[pipelineName]?.steps ?? []
      const steps = existing.map((s, i) => (i === index ? step : s))
      const ast: PipelineAST = {
        ...state.ast,
        pipelines: { ...state.ast.pipelines, [pipelineName]: { steps } }
      }
      if (state.projectPath != null) pushUpdate(state.projectPath, ast)
      return { ast }
    })
  },

  deleteStep: (pipelineName, index) => {
    set((state) => {
      if (state.ast == null) return {}
      const existing = state.ast.pipelines[pipelineName]?.steps ?? []
      const steps = existing.filter((_, i) => i !== index)
      const ast: PipelineAST = {
        ...state.ast,
        pipelines: { ...state.ast.pipelines, [pipelineName]: { steps } }
      }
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
