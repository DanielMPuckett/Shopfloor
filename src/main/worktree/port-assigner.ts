/**
 * Assigns unique port numbers to named ports for a given worktree session.
 *
 * @param portNames    Names of the ports (from ShopfloorConfig.environment.ports)
 * @param basePort     Lowest port number in the pool (default 3100)
 * @param sessionIndex Zero-based index of this session; each session occupies
 *                     a contiguous block of `portNames.length` ports.
 * @returns            Map of portName → assigned port number
 */
export function assignPorts(
  portNames: string[],
  basePort: number,
  sessionIndex: number
): Record<string, number> {
  const offset = sessionIndex * portNames.length
  const result: Record<string, number> = {}
  portNames.forEach((name, i) => {
    result[name] = basePort + offset + i
  })
  return result
}
