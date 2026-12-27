// M4-05: Monaco language id from a file's extension, for the general file
// editor — the one addition the design doc calls for over `YamlEditor.tsx`'s
// hardcoded `'yaml'`. Not exhaustive; unrecognized extensions fall back to
// `'plaintext'`, which Monaco renders fine (no syntax highlighting, still
// editable) rather than erroring.
const EXTENSION_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  md: 'markdown',
  mdx: 'markdown',
  html: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  py: 'python',
  sh: 'shell',
  bash: 'shell',
  sql: 'sql',
  toml: 'toml',
  xml: 'xml',
  rs: 'rust',
  go: 'go'
}

export function languageForPath(path: string): string {
  const name = path.split('/').pop() ?? path
  // `shopfloor.yaml`/`*.shopfloor.yaml` keep being recognized as yaml here
  // too, so YamlEditor's schema wiring (keyed on the same filenames) still
  // applies when this editor happens to open one of those files.
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  return EXTENSION_LANGUAGE[ext] ?? 'plaintext'
}

export function fileNameFromPath(path: string): string {
  return path.split('/').pop() ?? path
}
