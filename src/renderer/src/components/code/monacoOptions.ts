import type { Monaco } from '@monaco-editor/react'

// M4-05: the Monaco option set `YamlEditor.tsx` already used for
// `shopfloor.yaml`, lifted out so the general-purpose file editor
// (`FileEditorPane.tsx`) reuses the exact same config instead of a parallel
// copy — per the design doc's recommendation. `YamlEditor.tsx` itself now
// imports this instead of inlining the object. Callers still pass their own
// `readOnly` (and the diff view adds its own `renderSideBySide`) on top.
export const BASE_EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  lineNumbers: 'on',
  scrollBeyondLastLine: false,
  wordWrap: 'on',
  tabSize: 2,
  insertSpaces: true,
  automaticLayout: true
} as const

/** The editor's colours, matched to index.css. Monaco needs literal values, so these can't be tokens. */
export function defineShopfloorTheme(monaco: Monaco): void {
  monaco.editor.defineTheme('shopfloor-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#1e2427',
      'editor.foreground': '#e9ece7',
      'editorLineNumber.foreground': '#6f7c81',
      'editorLineNumber.activeForeground': '#e9ece7',
      'editor.lineHighlightBackground': '#252b2e',
      'editor.selectionBackground': '#5aa9e655',
      'editorCursor.foreground': '#e9ece7',
      'editorWidget.background': '#252b2e',
      'editorWidget.border': '#414b4f'
    }
  })
}

export function monacoTheme(theme: 'light' | 'dark'): string {
  return theme === 'dark' ? 'shopfloor-dark' : 'vs'
}
