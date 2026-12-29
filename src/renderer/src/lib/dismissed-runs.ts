/** Failed runs the person has closed. Shared by the Hub, the boards and the flowchart. */
const KEY = 'shopfloor.dismissedRuns'

export function dismissedRuns(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export function dismissRun(runId: string): void {
  localStorage.setItem(KEY, JSON.stringify([...dismissedRuns(), runId]))
}
