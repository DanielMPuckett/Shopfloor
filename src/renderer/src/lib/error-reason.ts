/** The reason a call to the main process failed. Electron puts the name of the call in front of it. */
export function errorReason(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback
  return err.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')
}
