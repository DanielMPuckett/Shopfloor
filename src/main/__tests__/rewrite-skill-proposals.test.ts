import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import {
  createRewriteSkillProposal,
  runToTryAgain,
  type RewriteSkillProposal,
  listRewriteSkillProposals,
  getPendingRewriteSkillProposals,
  approveRewriteSkillProposal,
  rejectRewriteSkillProposal,
  RewriteSkillProposalNotFoundError,
  RewriteSkillProposalAlreadyResolvedError
} from '../game/rewrite-skill-proposals'

// Real filesystem (a throwaway temp dir), real sqlite — this module's whole
// job is to mediate between the two, so mocking either would leave the
// actual approve-writes/reject-never-writes behavior untested.
describe('rewrite-skill-proposals', () => {
  let db: Database.Database
  let dir: string

  beforeEach(() => {
    db = getDatabase(':memory:')
    db.prepare(
      "INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('proj-1', 'p', '/fake', 0, 0)"
    ).run()
    dir = mkdtempSync(join(tmpdir(), 'shopfloor-rewrite-skill-'))
  })

  afterEach(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })

  function targetPath(): string {
    return join(dir, '.claude', 'skills', 'spec-adherence', 'SKILL.md')
  }

  it('creates a pending proposal with old_content null when no skill file exists yet', () => {
    const proposal = createRewriteSkillProposal(db, {
      projectId: 'proj-1',
      dimension: 'spec_adherence',
      targetPath: targetPath(),
      newContent: '# New skill content',
      rationale: 'missed AC #3'
    })

    expect(proposal.status).toBe('pending')
    expect(proposal.oldContent).toBeNull()
    expect(proposal.newContent).toBe('# New skill content')
    expect(proposal.rationale).toBe('missed AC #3')
    expect(existsSync(targetPath())).toBe(false)
  })

  it('captures old_content from the existing skill file, if one exists', () => {
    mkdirSync(join(dir, '.claude', 'skills', 'spec-adherence'), { recursive: true })
    writeFileSync(targetPath(), '# Old skill content', 'utf8')

    const proposal = createRewriteSkillProposal(db, {
      projectId: 'proj-1',
      dimension: 'spec_adherence',
      targetPath: targetPath(),
      newContent: '# New skill content',
      rationale: 'missed AC #3'
    })

    expect(proposal.oldContent).toBe('# Old skill content')
  })

  it('lists proposals for a project, and getPendingRewriteSkillProposals only returns pending ones', () => {
    const p1 = createRewriteSkillProposal(db, {
      projectId: 'proj-1',
      dimension: 'spec_adherence',
      targetPath: targetPath(),
      newContent: 'a',
      rationale: 'r1'
    })
    rejectRewriteSkillProposal(db, p1.id)
    createRewriteSkillProposal(db, {
      projectId: 'proj-1',
      dimension: 'code_quality',
      targetPath: join(dir, '.claude', 'skills', 'code-quality', 'SKILL.md'),
      newContent: 'b',
      rationale: 'r2'
    })

    expect(listRewriteSkillProposals(db, 'proj-1')).toHaveLength(2)
    const pending = getPendingRewriteSkillProposals(db, 'proj-1')
    expect(pending).toHaveLength(1)
    expect(pending[0]?.dimension).toBe('code_quality')
  })

  it('approve writes new_content to target_path (creating directories) and marks the proposal approved', () => {
    const proposal = createRewriteSkillProposal(db, {
      projectId: 'proj-1',
      dimension: 'spec_adherence',
      targetPath: targetPath(),
      newContent: '# New skill content',
      rationale: 'missed AC #3'
    })

    const approved = approveRewriteSkillProposal(db, proposal.id)

    expect(approved.status).toBe('approved')
    expect(approved.resolvedAt).not.toBeNull()
    expect(existsSync(targetPath())).toBe(true)
    expect(readFileSync(targetPath(), 'utf8')).toBe('# New skill content')

    const row = db.prepare('SELECT status FROM rewrite_skill_proposals WHERE id = ?').get(proposal.id) as {
      status: string
    }
    expect(row.status).toBe('approved')
  })

  it('lets the task be tried again after the last answer, when a change was accepted', () => {
    const propose = (dimension: string, runId = 'run-1', retry = true): RewriteSkillProposal =>
      createRewriteSkillProposal(db, { projectId: 'proj-1', dimension, targetPath: join(dir, dimension), newContent: 'x', rationale: '', runId, retry })
    const [one, two] = [propose('one'), propose('two')]
    const [three, four] = [propose('three', 'run-2'), propose('four', 'run-3', false)]
    expect(runToTryAgain(db, approveRewriteSkillProposal(db, one.id))).toBeNull()
    expect(runToTryAgain(db, rejectRewriteSkillProposal(db, two.id))).toBe('run-1')
    expect(runToTryAgain(db, rejectRewriteSkillProposal(db, three.id))).toBeNull()
    expect(runToTryAgain(db, approveRewriteSkillProposal(db, four.id))).toBeNull()
  })

  it('reject marks the proposal rejected and never writes to disk', () => {
    const proposal = createRewriteSkillProposal(db, {
      projectId: 'proj-1',
      dimension: 'spec_adherence',
      targetPath: targetPath(),
      newContent: '# New skill content',
      rationale: 'missed AC #3'
    })

    const rejected = rejectRewriteSkillProposal(db, proposal.id)

    expect(rejected.status).toBe('rejected')
    expect(existsSync(targetPath())).toBe(false)
  })

  it('throws RewriteSkillProposalNotFoundError for an unknown id', () => {
    expect(() => approveRewriteSkillProposal(db, 'nope')).toThrow(RewriteSkillProposalNotFoundError)
    expect(() => rejectRewriteSkillProposal(db, 'nope')).toThrow(RewriteSkillProposalNotFoundError)
  })

  it('throws RewriteSkillProposalAlreadyResolvedError when resolving a proposal twice', () => {
    const proposal = createRewriteSkillProposal(db, {
      projectId: 'proj-1',
      dimension: 'spec_adherence',
      targetPath: targetPath(),
      newContent: 'x',
      rationale: 'r'
    })
    approveRewriteSkillProposal(db, proposal.id)

    expect(() => approveRewriteSkillProposal(db, proposal.id)).toThrow(RewriteSkillProposalAlreadyResolvedError)
    expect(() => rejectRewriteSkillProposal(db, proposal.id)).toThrow(RewriteSkillProposalAlreadyResolvedError)
  })
})
