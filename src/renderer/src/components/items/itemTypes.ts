import {
  Activity, AppWindow, Bell, Binary, Box, BrainCircuit, Briefcase, Bug, CircuitBoard, ClipboardCheck,
  Cloud, Cpu, Database, FileText, Files, Fingerprint, FlaskConical, GitPullRequest, Image, KeyRound, LayoutTemplate,
  LineChart, MessageSquareText, Monitor, Package, Puzzle, Radio, ScrollText, Server, Shapes, Type, Video, Workflow,
  type LucideIcon
} from 'lucide-react'
import type { KnownItemType } from '@shared/item-types'

export interface ItemTypeInfo {
  label: string
  icon: LucideIcon
}

/**
 * Every kind of item tools pass to each other. A type is shown by its icon and
 * name, never by colour: colour means state, and 32 colours cannot be told apart.
 */
export const ITEM_TYPES = {
  text: { label: 'Text', icon: Type },
  image: { label: 'Image', icon: Image },
  pr: { label: 'Pull request', icon: GitPullRequest },
  'project-files': { label: 'Files', icon: Files },
  document: { label: 'Document', icon: FileText },
  task: { label: 'Task', icon: ClipboardCheck },
  diagram: { label: 'Diagram', icon: Workflow },
  design: { label: 'Design', icon: LayoutTemplate },
  video: { label: 'Video', icon: Video },
  circuit: { label: 'Circuit', icon: CircuitBoard },
  part: { label: 'Part', icon: Puzzle },
  board: { label: 'Circuit board', icon: Cpu },
  'logic-design': { label: 'Logic design', icon: Shapes },
  firmware: { label: 'Firmware', icon: Cpu },
  waveform: { label: 'Waveform', icon: Activity },
  capture: { label: 'Capture', icon: Radio },
  service: { label: 'Service', icon: Server },
  host: { label: 'Device', icon: Monitor },
  log: { label: 'Log', icon: ScrollText },
  metric: { label: 'Metric', icon: LineChart },
  alert: { label: 'Alert', icon: Bell },
  'test-run': { label: 'Test run', icon: FlaskConical },
  finding: { label: 'Finding', icon: Bug },
  evidence: { label: 'Evidence', icon: Fingerprint },
  case: { label: 'Case', icon: Briefcase },
  dataset: { label: 'Dataset', icon: Database },
  model: { label: 'Model', icon: BrainCircuit },
  package: { label: 'Package', icon: Package },
  'app-build': { label: 'App build', icon: AppWindow },
  binary: { label: 'Program', icon: Binary },
  'infra-plan': { label: 'Infrastructure plan', icon: Cloud },
  'secret-ref': { label: 'Secret name', icon: KeyRound },
  // Used by pipeline ports, but has no format of its own (src/shared/item-types.ts)
  'agent-output': { label: 'Agent output', icon: MessageSquareText }
} satisfies Record<KnownItemType | 'agent-output', ItemTypeInfo>

export type ItemType = keyof typeof ITEM_TYPES

/** Port types are open: a developer can name their own. Those show as a plain box with their name. */
export function itemTypeInfo(type: string): ItemTypeInfo {
  if (type === 'any') return { label: 'Anything', icon: Shapes }
  return (ITEM_TYPES as Record<string, ItemTypeInfo>)[type] ?? { label: type || 'Item', icon: Box }
}
