import { shell } from 'electron'

/** Opens a web page in the person's browser. Other addresses could start a program, so they are ignored. */
export function openLink(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}
