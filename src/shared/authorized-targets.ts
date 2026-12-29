// ---------------------------------------------------------------------------
// What a project's security tools may work on. A person fills this in; tools
// only read it. How it is enforced is in ADR-021.
// ---------------------------------------------------------------------------

/** What the person fills in. */
export interface AuthorizedTargetsInput {
  /** Who gave permission, and where that is written down. */
  permission: string
  /** The first and last day tools may be used, as YYYY-MM-DD on this computer. */
  from: string
  to: string
  /** Names, addresses and ranges such as 192.0.2.0/24. */
  targets: string[]
  /** What must be left alone, even inside a range above. A name covers every name under it. */
  except: string[]
  /** What else was agreed, for people and agents to read. */
  rules: string
}

/** One entry. A name keeps the addresses it had when the person saved the list. */
export interface AuthorizedTarget {
  target: string
  addresses?: string[]
}

export interface AuthorizedTargets extends Omit<AuthorizedTargetsInput, 'targets' | 'except'> {
  targets: AuthorizedTarget[]
  except: AuthorizedTarget[]
  savedAt: string
}

/** An attempt to reach something that isn't allowed. */
export interface RefusedAttempt {
  at: string
  tool: string
  action: string
  target: string
  reason: string
  pipeline?: string
  step?: string
  runId?: string
}

export interface AuthorizedTargetsState {
  list: AuthorizedTargets | null
  /** The newest first. */
  refused: RefusedAttempt[]
}
