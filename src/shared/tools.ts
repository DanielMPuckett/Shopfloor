import type { GraphNode, PipelineStep, Port, PortItem } from './pipeline-types'

// ---------------------------------------------------------------------------
// The tools built into Shopfloor and what each can do. This one list is what
// `shopfloor tool`, the pipeline editor and agents all go by. The rules every
// tool follows are in docs/tools/how-tools-work.md; what runs an action is in
// src/main/tools.
// ---------------------------------------------------------------------------

export interface ToolInfo {
  id: string
  name: string
  /** Item types this tool can receive. `any` accepts everything. Every tool also accepts a `task`. */
  accepts: readonly string[]
  /** Item types this tool can make. Every tool also returns the `task` it worked on. */
  produces?: readonly string[]
  /** Ids of the tools a person most often goes to next. */
  worksWith?: readonly string[]
  group?: string
  summary?: string
  /** The command a pipeline step runs, for example `shopfloor tool schematic-editor check-wiring`. */
  command?: string
}

export interface ToolOption {
  /** Written as `--name` on the command line. */
  name: string
  summary: string
  kind: 'text' | 'number' | 'flag'
  required?: boolean
}

export interface ToolAction {
  id: string
  name: string
  /** One sentence that says what it does and, for a check, when it passes. */
  summary: string
  options?: readonly ToolOption[]
  /**
   * Set when a person has to allow each use, with the reason, such as "It sends
   * traffic to the address below." The run waits for them.
   */
  approval?: string
  /**
   * Set when it works on another system: the required option that says which.
   * It then only runs on the project's authorized targets, and gets `network`
   * to reach them with (ADR-021).
   */
  target?: string
}

/** A tool that exists, with its actions. */
export interface BuiltTool extends ToolInfo {
  /** The kind of work it belongs to, such as "Electrical engineering". Learn groups the lessons by it. */
  field: string
  group: string
  summary: string
  actions: readonly ToolAction[]
}

/** One thing an action measured, so a person can see why it passed or failed. */
export interface ToolMeasure {
  name: string
  value: string | number
  /** Left out when it only informs. */
  ok?: boolean
}

/** What a tool's action found. Kept with the run. */
export interface ToolResult {
  tool: string
  action: string
  passed: boolean
  /** One sentence. */
  summary: string
  measures: ToolMeasure[]
}

export interface ToolActionOutcome {
  passed: boolean
  summary: string
  measures?: ToolMeasure[]
  /** What it made. Attached to the task it worked on, too. */
  items?: PortItem[]
}

export const BUILT_TOOLS: readonly BuiltTool[] = [
  {
    id: 'isolated-run-space',
    name: 'Isolated run space',
    group: 'Safe sandbox',
    field: 'Used by every field',
    summary: 'Runs a command that can reach only the files and addresses you allow.',
    accepts: ['project-files', 'binary', 'text'],
    produces: ['log', 'evidence'],
    worksWith: ['virtual-machine-manager', 'malware-analyzer', 'practice-targets'],
    actions: [
      {
        id: 'run',
        name: 'Run a command with limits',
        summary: 'Passes when the command ends with the expected exit code and tried nothing outside the limits of the project. It reads the text it receives from its input.',
        options: [
          { name: 'command', kind: 'text', required: true, summary: 'The command to run, such as npm test.' },
          { name: 'exit-code', kind: 'number', summary: 'The exit code it should end with. 0 when left out.' },
          { name: 'reset', kind: 'flag', summary: 'Undo every change to files when it does not pass.' }
        ]
      },
      {
        id: 'set-up',
        name: 'Set up this computer',
        summary: 'Prepares Windows for run spaces, once per computer. Other systems need nothing.',
        approval: 'It adds a Windows account and firewall rules to this computer, which run spaces need. Windows asks for permission too.'
      },
      {
        id: 'save-snapshot',
        name: 'Save a snapshot',
        summary: 'Saves all files that a command in the run space can change, so that you can go back to them.',
        options: [{ name: 'name', kind: 'text', required: true, summary: 'A name for the snapshot.' }]
      },
      { id: 'list-snapshots', name: 'List the snapshots', summary: 'Shows the snapshots of this project or run.' },
      {
        id: 'restore-snapshot',
        name: 'Go back to a snapshot',
        summary: 'Removes every change to files made since the snapshot, also your own.',
        options: [{ name: 'name', kind: 'text', required: true, summary: 'The name of the snapshot.' }]
      },
      {
        id: 'delete-snapshot',
        name: 'Delete a snapshot',
        summary: 'Deletes a snapshot and frees the space it took. Your files stay as they are.',
        options: [{ name: 'name', kind: 'text', required: true, summary: 'The name of the snapshot.' }]
      }
    ]
  },
  {
    id: 'password-and-secrets-vault',
    name: 'Password and secrets vault',
    group: 'Code and dependency security',
    field: 'Cyber security',
    summary: 'Keeps logins, keys and certificates encrypted on this computer, and hands them to pipelines without showing them.',
    accepts: ['text', 'secret-ref'],
    produces: ['secret-ref'],
    worksWith: ['secret-scanner', 'encryption-and-certificate-toolkit', 'server-connection-manager'],
    actions: [
      {
        id: 'check-refs',
        name: 'Check the named secrets',
        summary: 'Passes when every secret that the pipeline or an item names is in the vault, and none of their values are in the log of the run.'
      }
    ]
  },
  {
    id: 'schematic-editor',
    name: 'Schematic editor',
    group: 'Circuit lab',
    field: 'Electrical engineering',
    summary: 'Draws circuits from a parts library and checks the wiring.',
    accepts: ['project-files', 'text', 'part', 'circuit'],
    produces: ['circuit', 'finding', 'image', 'document', 'project-files'],
    worksWith: ['circuit-simulator', 'board-layout-editor', 'virtual-circuit-board'],
    actions: [
      {
        id: 'check-wiring',
        name: 'Check the wiring',
        summary: 'Passes when no schematic has an error, such as a pin without a connection, outputs that clash or missing power.',
        options: [
          { name: 'file', kind: 'text', summary: 'The schematic to check, also one of KiCad. When left out, the one it received, or else all of the project.' },
          { name: 'strict', kind: 'flag', summary: 'Do not pass with warnings either.' }
        ]
      },
      {
        id: 'import-kicad',
        name: 'Import a KiCad project',
        summary: 'Makes a schematic from a KiCad project, with the same parts and connections, and lists what it could not take over.',
        options: [
          { name: 'file', kind: 'text', required: true, summary: 'The main sheet, which ends in .kicad_sch.' },
          { name: 'to', kind: 'text', summary: 'The file to make, which ends in .circuit.yaml. Next to the original when left out.' },
          { name: 'replace', kind: 'flag', summary: 'Write over that file when it is already there.' }
        ]
      },
      {
        id: 'export',
        name: 'Export for other programs',
        summary: 'Writes a schematic as a KiCad project, a netlist, pictures and a PDF file.',
        options: [
          { name: 'file', kind: 'text', summary: 'The schematic to export. When left out, the one it received, or else all of the project.' },
          { name: 'as', kind: 'text', summary: 'kicad, netlist, pictures or pdf, or several of them with commas. All of them when left out.' },
          { name: 'to', kind: 'text', summary: 'The folder for the files. Next to the schematic when left out.' },
          { name: 'replace', kind: 'flag', summary: 'Write over files that are already there with other content.' }
        ]
      }
    ]
  },
  {
    id: 'packet-analyzer',
    name: 'Packet analyzer',
    group: 'Network lab and packet analyzer',
    field: 'IT',
    summary: 'Opens captures of network traffic, and shows who talked to whom and what went wrong.',
    accepts: ['capture', 'host'],
    produces: ['capture', 'evidence', 'dataset'],
    worksWith: ['network-intrusion-detector', 'web-traffic-inspector', 'network-troubleshooting-kit'],
    actions: [
      {
        id: 'analyze',
        name: 'Look for problems in a capture',
        summary: 'Passes when the capture has no unexpected address, no packet that was sent again and no connection that failed.',
        options: [
          { name: 'file', kind: 'text', summary: 'The capture to look at. When left out, the one it received, or else all of the project.' },
          { name: 'expect', kind: 'text', summary: 'The addresses and networks that may be in it, such as 192.168.1.0/24, 203.0.113.7. Any address is fine when left out.' },
          { name: 'repeats', kind: 'number', summary: 'How many packets may be sent again. None when left out.' }
        ]
      },
      {
        id: 'record',
        name: 'Record network traffic',
        summary: 'Records what goes through a network card of this computer. Passes when there was any traffic.',
        approval: 'It records network traffic, which can hold messages of other people. Only allow it on a network that you may monitor. The system can ask for your password too.',
        options: [
          { name: 'seconds', kind: 'number', summary: 'How long it records. 10 when left out, and an hour at most.' },
          { name: 'card', kind: 'text', summary: 'The network card, such as eth0. When left out, the first one that is connected.' },
          { name: 'address', kind: 'text', summary: 'Only record what goes to or comes from this address. A computer that the step received is used when left out.' }
        ]
      }
    ]
  },
  {
    id: 'work-board-and-backlog',
    name: 'Work board and backlog',
    group: 'Project and product planning',
    field: 'Project and product planning',
    summary: 'Tracks tasks through custom stages, with sprints and automation.',
    accepts: ['any'],
    produces: ['task'],
    worksWith: ['bug-tracker', 'timeline-and-schedule-planner', 'product-roadmap'],
    actions: [
      {
        id: 'check-ready',
        name: 'Check that a task is ready',
        summary: 'Passes when every task it receives has a clear goal and says what must be true for it to be done.'
      }
    ]
  }
]

/** Tools that still miss their screen or their lesson. Empty at the end of each phase (#138). */
export const UNFINISHED_TOOLS: readonly string[] = ['packet-analyzer']

export function findTool(id: string): BuiltTool | undefined {
  return BUILT_TOOLS.find((t) => t.id === id)
}

/** The tool and action an agent step names as `tool/action`. */
export function findToolAction(name: string): { tool: BuiltTool; action: ToolAction } | undefined {
  const [toolId, actionId] = name.split('/')
  const tool = findTool(toolId)
  const action = tool?.actions.find((a) => a.id === actionId)
  return tool != null && action != null ? { tool, action } : undefined
}

/** Why an agent step can't use what it names, or null when it can. */
export function toolAccessProblem(name: string): string | null {
  return findToolAction(name) != null ? null : `This agent may use "${name}", which Shopfloor doesn't have`
}

/** Characters that every system's shell passes on unchanged between double quotes. */
const PLAIN_TEXT = /^[^"$`%!\\\r\n]*$/
const NEEDS_QUOTES = /[^\w./:,=@+-]/

/** The settings of an action, by option name. */
export type ToolOptions = Record<string, string | true>

/** Why this text can't be a setting of a tool's step, or null when it can. */
export function optionProblem(text: string): string | null {
  return PLAIN_TEXT.test(text) ? null : 'Leave out " $ ` % ! \\ and line breaks'
}

/** The command that runs an action, as a pipeline step has it. */
export function toolCommand(toolId: string, actionId: string, options: ToolOptions = {}): string {
  const given = Object.entries(options).map(([name, value]) => {
    if (value === true) return ` --${name}`
    // With "=", a value may start with a dash
    return ` --${name}=${value === '' || NEEDS_QUOTES.test(value) ? `"${value}"` : value}`
  })
  return `shopfloor tool ${toolId} ${actionId}${given.join('')}`
}

export interface ToolCall {
  tool: string
  action: string
  options: ToolOptions
}

/**
 * The tool that a step runs. Null for any other step, and for a command that
 * does more, such as one with a pipe: that is only shown as a command.
 */
export function toolCall(step: PipelineStep): ToolCall | null {
  const exec = step.type === 'custom' ? step['exec'] : undefined
  const [, tool, action, rest] = (typeof exec === 'string' ? /^shopfloor tool ([\w-]+) ([\w-]+)((?: --[\w-]+(?:[= ](?:"[^"$`%!\\]*"|(?!--)[\w./:,=@+-]+))?)*)\s*$/.exec(exec) : null) ?? []
  if (tool == null) return null
  const options = [...rest.matchAll(/ --([\w-]+)(?:[= ](?:"([^"]*)"|((?!--)[\w./:,=@+-]+)))?/g)].map(([, name, quoted, plain]) => [name, quoted ?? plain ?? true] as const)
  return { tool, action, options: Object.fromEntries(options) }
}

/** What stops a tool's step from running, in words for the person. */
export function toolCallProblems(call: ToolCall): string[] {
  const tool = findTool(call.tool)
  if (tool == null) return [`Shopfloor has no tool "${call.tool}" yet`]
  const action = tool.actions.find((a) => a.id === call.action)
  if (action == null) return [`${tool.name} can't do "${call.action}"`]
  return (action.options ?? []).filter((o) => o.required === true && (call.options[o.name] ?? '') === '').map((o) => `Fill in: ${o.summary}`)
}

// ---------------------------------------------------------------------------
// Tools as steps
// ---------------------------------------------------------------------------

/**
 * The type every tool receives and returns. A task carries the items attached to
 * it, so any two tools can work together even when they share no other type.
 */
export const SHARED_TYPE = 'task'

/** One port for each type a tool takes and makes. The shared task comes first on both sides. */
export function toolPorts(tool: ToolInfo): Pick<GraphNode, 'inputPorts' | 'outputPorts'> {
  const ports = (side: 'in' | 'out', types: readonly string[] = []): Port[] =>
    // Nothing is required on its own: a step runs on whichever inputs are connected
    [...new Set([SHARED_TYPE, ...types])].map((type) => ({ id: `${side}-${type}`, type, minItems: 0, maxItems: null, allowsMixedTypes: false }))
  return { inputPorts: ports('in', tool.accepts), outputPorts: ports('out', tool.produces) }
}

/** The best way to join two steps: an item made for it if there is one, otherwise the task. */
export function joinPorts(source: Pick<GraphNode, 'outputPorts'>, target: Pick<GraphNode, 'inputPorts'>): { from: Port; to: Port } | null {
  const pairs = source.outputPorts.flatMap((from) =>
    target.inputPorts.filter((to) => to.type === from.type).map((to) => ({ from, to }))
  )
  const best = pairs.find((p) => p.from.type !== SHARED_TYPE) ?? pairs[0]
  if (best != null) return best
  const from = source.outputPorts.find((p) => p.type === 'any')
  // A tool that gets no task takes the run's own
  const to = target.inputPorts.find((p) => p.type === 'any') ?? (from != null ? (target.inputPorts.find((p) => p.type === SHARED_TYPE) ?? target.inputPorts[0]) : undefined)
  const sent = from ?? source.outputPorts[0]
  return sent != null && to != null ? { from: sent, to } : null
}
