/** What a terminal would show in the end, without colours and without the progress lines that were written over. */
export function plainOutput(text: string): string {
  return text
    .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-_])/g, '')
    .replace(/\r+\n/g, '\n')
    .replace(/^.*\r(?=.)/gm, '')
}
