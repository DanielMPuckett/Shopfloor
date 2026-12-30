import type * as React from 'react'
import type { History } from '@renderer/lib/use-history'
import type { LibraryKindId } from '@shared/library/kinds'
import { PartFields } from '@components/parts/PartFields'
import { PartSymbol } from '@components/parts/PartSymbol'
import { SymbolEditor } from '@components/parts/SymbolEditor'

export interface EditorProps<T> extends Omit<History<unknown>, 'now' | 'change'> {
  name: string
  value: T
  /** Changes with the same `key`, one after the other, are undone together. */
  onChange: (value: T, key?: string) => void
}

/** What a tool gives the library's screens to show and change its own kind of entry. */
export interface EntryView<T> {
  Preview: React.ComponentType<{ name: string; value: T }>
  Fields: React.ComponentType<{ value: T; onChange: (value: T, key?: string) => void }>
  /** Where it can be drawn. Without it, the preview is shown while it is changed. */
  Editor?: React.ComponentType<EditorProps<T>>
}

const VIEWS = {
  part: { Preview: PartSymbol, Fields: PartFields, Editor: SymbolEditor }
} satisfies Record<LibraryKindId, unknown>

export const entryView = (kind: LibraryKindId): EntryView<unknown> => VIEWS[kind] as unknown as EntryView<unknown>
