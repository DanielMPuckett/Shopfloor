import * as React from 'react'
import { Link, useParams } from 'react-router-dom'
import { TOOL_SCREENS } from '@components/tools/screens'
import { toolScreen, WORK_BOARD } from '@renderer/lib/send-to'
import { BUILT_TOOLS, type BuiltTool } from '@shared/tools'

/** Every tool that has a screen, by field. */
export function ToolsPage(): React.JSX.Element {
  const { id = '' } = useParams<{ id: string }>()
  const fields = new Map<string, BuiltTool[]>()
  for (const tool of BUILT_TOOLS) {
    if (tool.id === WORK_BOARD || Object.hasOwn(TOOL_SCREENS, tool.id)) fields.set(tool.field, [...(fields.get(tool.field) ?? []), tool])
  }
  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <h1 className="text-xl font-bold">Tools</h1>
      {[...fields].sort(([a], [b]) => a.localeCompare(b)).map(([field, tools]) => (
        <section key={field} aria-label={field} className="mt-6 max-w-3xl">
          <h2 className="border-b border-border pb-1 text-xs font-semibold text-text-muted">{field}</h2>
          <ul className="divide-y divide-border">
            {[...tools].sort((a, b) => a.name.localeCompare(b.name)).map((tool) => (
              <li key={tool.id}>
                <Link to={toolScreen(id, tool.id)} className="group block py-3">
                  <span className="text-sm font-semibold group-hover:underline">{tool.name}</span>
                  <span className="block text-sm text-text-muted">{tool.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
