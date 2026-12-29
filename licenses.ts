import { execSync } from 'child_process'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import type { Plugin } from 'vite'
import type { PackageLicense } from './src/shared/licenses'

/** Licenses that let anyone pass the software on inside Shopfloor. docs/MAINTENANCE.md explains the list. */
const ALLOWED = [
  '0BSD', 'Apache-2.0', 'BlueOak-1.0.0', 'BSD-2-Clause', 'BSD-3-Clause', 'CC0-1.0', 'ISC', 'MIT', 'OFL-1.1',
  'Python-2.0', 'Unlicense'
]

/** Packages with another license, and why they may ship anyway. */
const EXCEPTIONS: Array<{ name: RegExp; reason: string }> = [
  {
    name: /^@anthropic-ai\/claude-agent-sdk(-[\w-]+)?$/,
    reason:
      "Anthropic's own terms. They allow a product to include Claude Code, unchanged, when each person signs in with an account or key of their own: https://code.claude.com/docs/en/legal-and-compliance"
  }
]

/** `license` is one name, or names joined with OR and AND. */
export function isAllowed(name: string, license: string): boolean {
  if (EXCEPTIONS.some((e) => e.name.test(name))) return true
  return license
    .replace(/[()]/g, '')
    .split(' OR ')
    .some((choice) => choice.split(' AND ').every((l) => ALLOWED.includes(l)))
}

function textOf(dir: string): string {
  return readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && /^(licen[cs]e|copying|notice)/i.test(f.name))
    .map((f) => readFileSync(join(dir, f.name), 'utf8').trim())
    .join('\n\n')
}

interface PnpmPackage {
  name: string
  versions: string[]
  paths: string[]
  license: string
}

/** Every package that ships with the app: the production dependencies, and Electron. */
export function listLicenses(root = process.cwd()): PackageLicense[] {
  const json = execSync('pnpm licenses list --prod --json', { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const packages = Object.values(JSON.parse(json) as Record<string, PnpmPackage[]>).flat()
  const electron = join(root, 'node_modules/electron')
  const { version } = JSON.parse(readFileSync(join(electron, 'package.json'), 'utf8')) as { version: string }
  return [
    ...packages.map((p) => ({ name: p.name, version: p.versions.join(', '), license: p.license, text: textOf(p.paths[0]) })),
    { name: 'electron', version, license: 'MIT', text: textOf(electron) }
  ].sort((a, b) => a.name.localeCompare(b.name))
}

const ID = 'virtual:licenses'

/** Gives the app the list as `virtual:licenses`, made while building. */
export function licenseList(): Plugin {
  return {
    name: 'license-list',
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    load: (id) => (id === `\0${ID}` ? `export default ${JSON.stringify(listLicenses())}` : null)
  }
}
