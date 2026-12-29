import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// `text-2xs` is a Shopfloor size (see index.css). Without this, tailwind-merge
// reads it as a colour and drops whichever text colour sits beside it.
const twMerge = extendTailwindMerge({
  extend: { classGroups: { 'font-size': [{ text: ['2xs'] }] } }
})

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

/** What went wrong, without the "Error invoking remote method" that Electron puts in front. */
export function errorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  return message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')
}

/** The end of a path, which is the part that tells projects apart. Show the whole path on hover. */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join('/')}`
}
