import { mkdir, readdir, readFile, writeFile } from 'fs/promises'
import { dirname } from 'path'
import type { McpTool, McpToolResult } from '../../shared/provider-types'
import { resolveInside } from '../worktree/confine'

// ---------------------------------------------------------------------------
// File tools for models that bring none of their own. Claude, Codex and Grok Build
// ship with their own; a model behind Ollama can only call what it is given.
// Every path is confined to the run's own copy of the project.
// ---------------------------------------------------------------------------

/** Most of a small local model's memory would be gone after one bigger file. */
const MAX_READ_CHARS = 40_000
const MAX_LIST_ENTRIES = 500

function text(args: Record<string, unknown>, name: string): string {
  const value = args[name]
  if (typeof value !== 'string') throw new Error(`"${name}" is missing or is not text.`)
  return value
}

/** The tools' errors go back to the model, which can correct itself. */
function fileTool(
  root: string,
  tool: Omit<McpTool, 'call'>,
  run: (args: Record<string, unknown>, locate: (path: string) => string) => Promise<string>
): McpTool {
  const locate = (path: string): string => {
    const target = resolveInside(root, path)
    if (target == null) throw new Error(`"${path}" is outside the project, so it can't be used.`)
    return target
  }
  return {
    ...tool,
    async call(args): Promise<McpToolResult> {
      try {
        return { content: await run(args, locate) }
      } catch (err) {
        return { content: `Error: ${err instanceof Error ? err.message : String(err)}` }
      }
    }
  }
}

// No lone "." in these texts: a small model then named its file ".word.txt", 8 times of 8 (ministral-3:3b)
const path = { type: 'string', description: 'Path relative to the project folder, such as notes.txt or src/app.ts' }

export function createFileTools(root: string): McpTool[] {
  return [
    fileTool(
      root,
      {
        name: 'list_files',
        description: 'Lists the files and folders in one folder of the project. Folder names end with a slash.',
        inputSchema: {
          type: 'object',
          properties: { path: { ...path, description: 'Folder relative to the project folder, such as src. Leave it out for the project folder itself' } }
        }
      },
      async (args, locate) => {
        const folder = args['path'] == null || args['path'] === '' ? '.' : text(args, 'path')
        const entries = await readdir(locate(folder), { withFileTypes: true })
        const names = entries
          .filter((entry) => entry.name !== '.git')
          .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
          .sort()
        if (names.length === 0) return 'The folder is empty.'
        const more = names.length - MAX_LIST_ENTRIES
        return names.slice(0, MAX_LIST_ENTRIES).join('\n') + (more > 0 ? `\n(${more} more not shown)` : '')
      }
    ),
    fileTool(
      root,
      {
        name: 'read_file',
        description: 'Returns the text of one file in the project.',
        inputSchema: { type: 'object', properties: { path }, required: ['path'] }
      },
      async (args, locate) => {
        const content = await readFile(locate(text(args, 'path')), 'utf8')
        return content.length > MAX_READ_CHARS
          ? `${content.slice(0, MAX_READ_CHARS)}\n(cut here: the file has ${content.length} characters)`
          : content
      }
    ),
    fileTool(
      root,
      {
        name: 'write_file',
        description:
          'Creates a file with the given content, or replaces the whole file if it exists. To change part of a file, use edit_file.',
        inputSchema: {
          type: 'object',
          properties: { path, content: { type: 'string', description: 'The complete new content of the file' } },
          required: ['path', 'content']
        }
      },
      async (args, locate) => {
        const target = locate(text(args, 'path'))
        const content = text(args, 'content')
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, content)
        return `Wrote ${text(args, 'path')}.`
      }
    ),
    fileTool(
      root,
      {
        name: 'edit_file',
        description: 'Replaces one piece of text in a file. Read the file first, and copy the old text exactly.',
        inputSchema: {
          type: 'object',
          properties: {
            path,
            old_text: { type: 'string', description: 'The exact text to replace. It must occur once in the file' },
            new_text: { type: 'string', description: 'The text to put in its place' }
          },
          required: ['path', 'old_text', 'new_text']
        }
      },
      async (args, locate) => {
        const target = locate(text(args, 'path'))
        const oldText = text(args, 'old_text')
        const newText = text(args, 'new_text')
        const content = await readFile(target, 'utf8')
        const count = oldText === '' ? 0 : content.split(oldText).length - 1
        if (count !== 1) {
          throw new Error(
            count === 0
              ? 'old_text was not found in the file. Read the file and copy the text exactly.'
              : `old_text occurs ${count} times in the file. Include more of the text around it.`
          )
        }
        // A function, so that "$&" and the like in the new text stay as they are.
        await writeFile(target, content.replace(oldText, () => newText))
        return `Changed ${text(args, 'path')}.`
      }
    )
  ]
}
