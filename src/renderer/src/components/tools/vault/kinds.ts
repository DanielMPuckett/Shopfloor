import { KeyRound, LockKeyhole, ScrollText, StickyNote } from 'lucide-react'
import type { SecretKind } from '@shared/vault'

export const KIND_LABELS: Readonly<Record<SecretKind, string>> = { login: 'Login', key: 'Key', certificate: 'Certificate', note: 'Note' }
export const KIND_ICONS: Readonly<Record<SecretKind, typeof KeyRound>> = { login: LockKeyhole, key: KeyRound, certificate: ScrollText, note: StickyNote }
