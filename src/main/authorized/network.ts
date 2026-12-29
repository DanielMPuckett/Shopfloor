import { request as httpRequest, type IncomingHttpHeaders } from 'http'
import { request as httpsRequest } from 'https'
import { connect as connectSocket, isIP, type Socket } from 'net'
import type { AuthorizedTargets, RefusedAttempt } from '../../shared/authorized-targets'
import { projectOf } from '../project-folder'
import { addressProblem, dateProblem, hostProblem, isRange, plainHost, rangeProblem } from './scope'
import { findAddresses, findTargetsFolder, projectTargetsFolder, readTargets, recordRefused, type FindAddresses } from './store'

// ---------------------------------------------------------------------------
// The only way for a tool that tests other systems to reach them. Every
// connection is checked against the project's list, and goes to the very
// address that was checked: a name is looked up once, not again on connecting.
// ---------------------------------------------------------------------------

export class TargetRefused extends Error {}

export interface AuthorizedResponse {
  /** Where the answer came from, after redirects. */
  url: string
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
}

export interface AuthorizedRequest {
  method?: string
  headers?: Record<string, string>
  body?: string | Buffer
  /** Redirects to follow. Each one is checked. */
  redirects?: number
  timeoutMs?: number
  maxBytes?: number
}

const REDIRECTS = [301, 302, 303, 307, 308]

export class AuthorizedNetwork {
  constructor(
    /** What the list says, for a tool that shows or passes on the rules. */
    readonly list: AuthorizedTargets,
    private readonly refused: (target: string, reason: string) => void,
    private readonly find: FindAddresses = findAddresses,
    private readonly now: () => Date = () => new Date()
  ) {}

  /** The addresses that `target` may be reached at. Refused when none is allowed. */
  async check(target: string): Promise<string[]> {
    const late = dateProblem(this.list, this.now())
    if (late != null) return this.refuse(target, late)
    const host = plainHost(target)
    if (host == null) return this.refuse(target, `"${target}" is not a name or an address.`)
    // Before the lookup, which is already a message about the target
    const byName = hostProblem(this.list, host)
    if (byName != null) return this.refuse(target, byName)
    const addresses = isIP(host) !== 0 ? [host] : await this.find(host).catch(() => [])
    if (addresses.length === 0) throw new Error(`${host} could not be found.`)
    const allowed = addresses.filter((address) => addressProblem(this.list, host, address) == null)
    return allowed.length > 0 ? allowed : this.refuse(target, addressProblem(this.list, host, addresses[0]) ?? 'It is not allowed.')
  }

  /** Checks what an action is aimed at, which can also be a web address, a name with a port or a range. */
  async checkAim(aim: string): Promise<void> {
    if (!isRange(aim)) return void (await this.check(hostOf(aim)))
    const problem = dateProblem(this.list, this.now()) ?? rangeProblem(this.list, aim)
    if (problem != null) this.refuse(aim, problem)
  }

  /** An open connection. */
  async connect(host: string, port: number, timeoutMs = 10_000): Promise<Socket> {
    const [address] = await this.check(host)
    return new Promise((resolve, reject) => {
      const socket = connectSocket({ host: address, port })
      socket.setTimeout(timeoutMs, () => socket.destroy(new Error(`${host}:${port} did not answer.`)))
      socket.once('error', reject)
      socket.once('connect', () => {
        socket.off('error', reject)
        socket.setTimeout(0)
        resolve(socket)
      })
    })
  }

  async request(url: string, { redirects = 5, headers = {}, method = 'GET', body, ...limits }: AuthorizedRequest = {}): Promise<AuthorizedResponse> {
    const response = await this.send(url, { method, headers, body, ...limits })
    const { location } = response.headers
    if (!REDIRECTS.includes(response.status) || location == null || redirects === 0) return response

    const next = new URL(location, url)
    const elsewhere = next.origin !== new URL(url).origin
    const asGet = (response.status === 303 && method !== 'HEAD') || (response.status < 303 && method === 'POST')
    const left = asGet ? ['content-type', 'content-length'] : []
    // A sign-in belongs to the site it was meant for
    if (elsewhere) left.push('authorization', 'cookie', 'host', 'proxy-authorization')
    return this.request(next.href, {
      ...limits,
      method: asGet ? 'GET' : method,
      headers: Object.fromEntries(Object.entries(headers).filter(([name]) => !left.includes(name.toLowerCase()))),
      ...(asGet ? {} : { body }),
      redirects: redirects - 1
    })
  }

  private async send(url: string, { method, headers, body, timeoutMs = 30_000, maxBytes = 10_000_000 }: AuthorizedRequest): Promise<AuthorizedResponse> {
    const { protocol, hostname, host, port, pathname, search } = new URL(url)
    if (protocol !== 'http:' && protocol !== 'https:') return this.refuse(url, `Only http and https addresses can be opened, not ${protocol}`)
    const [address] = await this.check(hostname)
    const name = plainHost(hostname) ?? hostname
    return new Promise((resolve, reject) => {
      const request = (protocol === 'https:' ? httpsRequest : httpRequest)(
        {
          host: address,
          port: port === '' ? undefined : port,
          path: `${pathname}${search}`,
          method,
          headers: { host, ...headers },
          // No shared connections and no proxy: this goes to the checked address itself
          agent: false,
          signal: AbortSignal.timeout(timeoutMs),
          ...(protocol === 'https:' && isIP(name) === 0 ? { servername: name } : {})
        },
        (response) => {
          const parts: Buffer[] = []
          let size = 0
          response.on('data', (part: Buffer) => {
            size += part.length
            if (size > maxBytes) request.destroy(new Error(`${url} sent more than ${maxBytes} bytes.`))
            else parts.push(part)
          })
          response.once('error', reject)
          response.once('end', () => resolve({ url, status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(parts) }))
        }
      )
      request.once('error', reject)
      request.end(body)
    })
  }

  private refuse(target: string, reason: string): never {
    this.refused(target, reason)
    throw new TargetRefused(`Refused: ${reason}`)
  }
}

/** The name or address in what an action is aimed at. */
function hostOf(aim: string): string {
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(aim)) return URL.canParse(aim) ? new URL(aim).hostname : aim
  return /^(\[.+\]|[^:]+):\d+$/.exec(aim)?.[1] ?? aim
}

/** The network for one use of an action, by the list of the project that `cwd` is in. */
export function openNetwork(
  cwd: string,
  use: Pick<RefusedAttempt, 'tool' | 'action' | 'pipeline' | 'step' | 'runId'>,
  aim: string,
  root?: string
): AuthorizedNetwork {
  const folder = findTargetsFolder(cwd, root)
  const list = folder != null ? readTargets(folder) : null
  const record = (target: string, reason: string, to: string): void => recordRefused(to, { at: new Date().toISOString(), ...use, target, reason })
  if (folder == null || list == null) {
    const reason = "This project has no list of authorized targets. A person can make one in the project's settings."
    record(aim, reason, projectTargetsFolder(projectOf(cwd), root))
    throw new TargetRefused(`Refused: ${reason}`)
  }
  return new AuthorizedNetwork(list, (target, reason) => record(target, reason, folder))
}
