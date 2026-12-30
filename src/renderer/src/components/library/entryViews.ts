import type * as React from 'react'
import type { LibraryKindId } from '@shared/library/kinds'
import { PartFields } from '@components/parts/PartFields'
import { PartSymbol } from '@components/parts/PartSymbol'

/** What a tool gives the library's screens to show and change its own kind of entry. */
export interface EntryView<T> {
  Preview: React.ComponentType<{ name: string; value: T }>
  Fields: React.ComponentType<{ value: T; onChange: (value: T) => void }>
}

const VIEWS = {
  part: { Preview: PartSymbol, Fields: PartFields }
} satisfies Record<LibraryKindId, unknown>

export const entryView = (kind: LibraryKindId): EntryView<unknown> => VIEWS[kind] as unknown as EntryView<unknown>
