import { describe, expect, it } from 'vitest'
import { isAllowed, listLicenses } from '../../../licenses'

describe('licenses', () => {
  it('allows only what may ship with Shopfloor', () => {
    for (const ok of ['MIT', '(MPL-2.0 OR Apache-2.0)', 'MIT AND ISC']) expect(isAllowed('some-package', ok), ok).toBe(true)
    for (const no of ['GPL-3.0', 'MIT AND GPL-3.0', 'Unknown', '(AGPL-3.0 OR SSPL-1.0)']) expect(isAllowed('some-package', no), no).toBe(false)
  })

  // When this fails: see "License check" in docs/MAINTENANCE.md
  it('of every package that ships are allowed', { timeout: 60_000 }, () => {
    const all = listLicenses()
    expect(all.length).toBeGreaterThan(100)
    expect(all.map((p) => p.name)).toContain('electron')
    expect(all.filter((p) => !isAllowed(p.name, p.license)).map((p) => `${p.name}: ${p.license}`)).toEqual([])
  })
})
