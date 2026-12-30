import type * as React from 'react'
import type { OpenedItem, Project } from '@shared/ipc-types'
import { PacketsScreen } from './packets/PacketsScreen'
import { RunSpaceScreen } from './run-space/RunSpaceScreen'
import { SchematicScreen } from './schematic/SchematicScreen'
import { VaultScreen } from './vault/VaultScreen'

export interface ToolScreenProps {
  project: Project
  /** What was sent here, or nothing when the person opened the tool themselves. */
  opened: OpenedItem | null
}

/** The screen of each built tool, by its id. The Work board's is the Board, at an address of its own. */
export const TOOL_SCREENS: Readonly<Record<string, React.ComponentType<ToolScreenProps>>> = {
  'isolated-run-space': RunSpaceScreen,
  'packet-analyzer': PacketsScreen,
  'password-and-secrets-vault': VaultScreen,
  'schematic-editor': SchematicScreen
}
