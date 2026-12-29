export const REPOSITORY = 'https://github.com/DanielMPuckett/Shopfloor'

export interface ProblemReport {
  title: string
  details: string
  version: string
  system: string
}

/** Exactly what the GitHub issue will say. */
export function reportText({ details, version, system }: ProblemReport): string {
  return `${details.trim() === '' ? '(no details)' : details.trim()}\n\nShopfloor ${version}\n${system}`
}

/** GitHub's form for a new issue, filled in. Nothing is sent until the person sends the form there. */
export function reportUrl(report: ProblemReport): string {
  const query = new URLSearchParams({ title: report.title.trim(), body: reportText(report) })
  return `${REPOSITORY}/issues/new?${query}`
}
