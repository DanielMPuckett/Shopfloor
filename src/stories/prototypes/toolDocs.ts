/// <reference types="vite/client" />
import type { ToolInfo } from '@components/tools/toolInfo'

/** The planned tools, read straight from docs/tools, so the prototypes cannot drift from the documents. */
const FILES = import.meta.glob<string>('../../../docs/tools/*/*.md', { query: '?raw', import: 'default', eager: true })

function types(doc: string, field: string): string[] {
  const line = new RegExp(`^- \\*\\*${field}:\\*\\*(.*)$`, 'm').exec(doc)?.[1] ?? ''
  return [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1])
}

export function parseToolDoc(path: string, doc: string): ToolInfo {
  const id = path.split('/').pop()?.replace('.md', '') ?? path
  const lines = doc.split(/\r?\n/)
  const next = /^- \*\*Works with:\*\*(.*)$/m.exec(doc)?.[1] ?? ''
  return {
    id,
    name: lines[0].replace(/^# /, ''),
    summary: lines[2],
    group: /^- \*\*Group:\*\*\s*([^,\r\n]*)/m.exec(doc)?.[1],
    accepts: types(doc, 'Receives'),
    produces: types(doc, 'Produces'),
    worksWith: [...next.matchAll(/([\w-]+)\.md\)/g)].map((m) => m[1]),
    command: /^\s+exec: (.*)$/m.exec(doc)?.[1].trim()
  }
}

export const ALL_TOOLS: readonly ToolInfo[] = Object.entries(FILES).map(([path, doc]) => parseToolDoc(path, doc))
