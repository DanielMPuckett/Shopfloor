import type { Plugin } from 'vite'

/**
 * The code editor's package builds its own background workers wherever it is bundled. Shopfloor uses the
 * ready-made ones instead (monacoSetup.ts), so this skips that: the TypeScript worker alone needs more
 * memory than some build machines give.
 */
export function skipMonacoWorkers(): Plugin {
  return {
    name: 'skip-monaco-workers',
    enforce: 'pre',
    transform(code, id) {
      if (!/monaco-editor.*[\\/]languages[\\/]features[\\/]\w+[\\/]workerManager\.js/.test(id)) return null
      return { code: code.replace(/createWorker: \(\) => new Worker\(new URL\([^)]*\), \{[^}]*\}\),/, ''), map: null }
    }
  }
}
