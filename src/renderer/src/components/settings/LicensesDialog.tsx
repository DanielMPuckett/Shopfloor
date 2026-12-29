import * as React from 'react'
import type { PackageLicense } from '@shared/licenses'
import { Dialog, DialogContent } from '@components/ui/Dialog'

/** The software inside Shopfloor, each with its license. */
export function LicensesDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [licenses, setLicenses] = React.useState<PackageLicense[] | null>(null)
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    import('virtual:licenses').then((m) => setLicenses(m.default)).catch(() => setFailed(true))
  }, [])

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        size="lg"
        title="Software in Shopfloor"
        description="Shopfloor is made with these packages. Chromium, the browser inside it, lists its own in LICENSES.chromium.html, in the folder where Shopfloor is installed."
      >
        {failed ? (
          <p role="alert" className="text-sm text-error">The list could not be read.</p>
        ) : licenses == null ? (
          <p className="text-sm text-text-muted">Loading…</p>
        ) : (
          <ul aria-label="Packages" className="divide-y divide-border text-sm">
            {licenses.map(({ name, version, license, text }) => (
              <li key={name} className="py-2">
                <details>
                  <summary className="cursor-pointer text-text">
                    {name} <span className="text-text-muted">{version}, {license === 'Unknown' ? 'own terms' : license}</span>
                  </summary>
                  <pre className="mt-2 whitespace-pre-wrap bg-floor p-3 font-mono text-xs text-text-muted">
                    {text === '' ? `This package came without a license text. Its license is ${license}.` : text}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
