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
