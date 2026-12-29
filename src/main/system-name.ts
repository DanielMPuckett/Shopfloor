import { readFileSync } from 'fs'
import { release, version } from 'os'

/** The operating system in words, such as "macOS 15.1, arm64", for a problem report. */
export function systemName(): string {
  return `${name()}, ${process.arch}`
}

function name(): string {
  if (process.platform === 'darwin') return `macOS ${process.getSystemVersion()}`
  if (process.platform === 'win32') return `${version()} (${release()})`
  try {
    const pretty = /^PRETTY_NAME="?([^"\n]+)/m.exec(readFileSync('/etc/os-release', 'utf8'))
    if (pretty != null) return pretty[1]
  } catch {
    // Not every Linux has the file.
  }
  return `Linux ${release()}`
}
