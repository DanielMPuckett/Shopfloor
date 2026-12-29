import { BlockList, isIP } from 'net'
import type { AuthorizedTarget, AuthorizedTargets } from '../../shared/authorized-targets'

// ---------------------------------------------------------------------------
// Decides whether an address is on a project's list. Nothing here sends anything.
// ---------------------------------------------------------------------------

const family = (address: string): 'ipv4' | 'ipv6' => (isIP(address) === 4 ? 'ipv4' : 'ipv6')

/** One spelling for every way to write the same name or address. Null when it is neither. */
export function plainHost(text: string): string | null {
  const bare = text.trim().replace(/^\[(.*)\]$/, '$1')
  if (bare === '' || !/^[^\s/\\?#@%*]+$/.test(bare)) return null
  const ip6 = isIP(bare) === 6
  if (!ip6 && bare.includes(':')) return null
  let host: string
  try {
    host = new URL(`http://${ip6 ? `[${bare}]` : bare}/`).hostname.replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '')
  } catch {
    return null
  }
  // The same computer as the IPv4 address inside it
  const inner = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(host)
  if (inner != null) {
    const [high, low] = [parseInt(inner[1], 16), parseInt(inner[2], 16)]
    return [high >> 8, high & 255, low >> 8, low & 255].join('.')
  }
  return host === '' ? null : host
}

/** An address range such as 192.0.2.0/24. Null when it is not one. */
function plainRange(text: string): { address: string; bits: number } | null {
  const [, start, size] = /^(.+)\/(\d{1,3})$/.exec(text.trim()) ?? []
  if (start == null || isIP(start.trim()) === 0) return null
  const address = plainHost(start)
  const bits = Number(size)
  if (address == null || isIP(address) !== isIP(start.trim()) || bits > (isIP(address) === 4 ? 32 : 128)) return null
  return { address, bits }
}

/** An entry as it is kept, or null when tools could not go by it. */
export function plainTarget(text: string): string | null {
  const range = plainRange(text)
  return range != null ? `${range.address}/${range.bits}` : plainHost(text)
}

export const isName = (target: string): boolean => !target.includes('/') && isIP(target) === 0

function rangesOf(entries: AuthorizedTarget[]): BlockList {
  const list = new BlockList()
  for (const { target } of entries) {
    const range = plainRange(target)
    if (range != null) list.addSubnet(range.address, range.bits, family(range.address))
    else if (!isName(target)) list.addAddress(target, family(target))
  }
  return list
}

/** Why nothing may be reached today, or null. */
export function dateProblem(list: AuthorizedTargets, now: Date): string | null {
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  if (today < list.from) return `The permission starts on ${list.from}.`
  if (today > list.to) return `The permission ended on ${list.to}.`
  return null
}

const under = (name: string, parent: string): boolean => name === parent || name.endsWith(`.${parent}`)

/** Why this name or address may not be used as a target, before it is looked up. */
export function hostProblem(list: AuthorizedTargets, host: string): string | null {
  const blocked = list.except.find((e) => isName(e.target) && under(host, e.target))
  return blocked != null ? `${host} must be left alone.` : null
}

/**
 * Why `host` at `address` may not be reached. `host` is what the tool asked for,
 * which can be the address itself.
 */
export function addressProblem(list: AuthorizedTargets, host: string, address: string): string | null {
  const byName = hostProblem(list, host)
  if (byName != null) return byName
  const where = host === address ? address : `${host} leads to ${address}, which`
  if (rangesOf(list.except).check(address, family(address))) return `${where} must be left alone.`
  const listed = list.targets.find((t) => t.target === host && isName(host))
  if (listed?.addresses?.includes(address) === true) return null
  if (!rangesOf(list.targets).check(address, family(address))) return `${where} is not on the list of authorized targets.`
  // One server can have several names. By its address alone, the one to leave alone could answer.
  const shared = list.except.find((e) => e.addresses?.includes(address) === true)
  return shared != null && listed == null ? `${where} also belongs to ${shared.target}, which must be left alone.` : null
}

/** Why a whole range may not be a target. It has to be inside one entry. */
export function rangeProblem(list: AuthorizedTargets, text: string): string | null {
  const range = plainRange(text)
  if (range == null) return `"${text}" is not a range of addresses.`
  const inside = list.targets.some(({ target }) => {
    const allowed = plainRange(target) ?? (isName(target) ? null : { address: target, bits: isIP(target) === 4 ? 32 : 128 })
    return allowed != null && allowed.bits <= range.bits && isIP(allowed.address) === isIP(range.address) && rangesOf([{ target: `${allowed.address}/${allowed.bits}` }]).check(range.address, family(range.address))
  })
  return inside ? null : `${text} is not completely on the list of authorized targets.`
}

export const isRange = (text: string): boolean => plainRange(text) != null
