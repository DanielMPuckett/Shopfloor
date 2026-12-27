import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { readLatestCodexUsage } from '../providers/codex-usage'

// M5-05: readLatestCodexUsage reads real Codex CLI session JSONL logs from
// disk (under CODEX_HOME/sessions/<y>/<m>/<d>/rollout-*.jsonl) — these tests
// build real temp session log files rather than mocking fs, so a layout/
// shape mismatch with the real parser would actually be caught.
describe('readLatestCodexUsage', () => {
  let codexHome: string
  let worktreePath: string
  const originalCodexHome = process.env['CODEX_HOME']

  beforeEach(async () => {
    codexHome = await mkdtemp(join(tmpdir(), 'sf-codex-home-'))
    worktreePath = join(tmpdir(), 'sf-codex-worktree')
    process.env['CODEX_HOME'] = codexHome
  })

  afterEach(async () => {
    if (originalCodexHome != null) process.env['CODEX_HOME'] = originalCodexHome
    else delete process.env['CODEX_HOME']
    await rm(codexHome, { recursive: true, force: true })
  })

  async function writeSessionLog(relativeDir: string, fileName: string, lines: unknown[]): Promise<void> {
    const dir = join(codexHome, 'sessions', relativeDir)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, fileName), lines.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf-8')
  }

  it('extracts input/output/cached/total tokens from the last token_count event', async () => {
    await writeSessionLog('2026/10/09', 'rollout-a.jsonl', [
      { type: 'session_meta', payload: { type: 'session_meta', cwd: worktreePath } },
      {
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: { input_tokens: 100, output_tokens: 20, cached_input_tokens: 50, total_tokens: 120 }
          }
        }
      },
      {
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: { input_tokens: 150, output_tokens: 35, cached_input_tokens: 80, total_tokens: 185 }
          }
        }
      }
    ])

    const usage = readLatestCodexUsage(worktreePath, 0)

    expect(usage).toEqual({ inputTokens: 150, outputTokens: 35, cachedInputTokens: 80, totalTokens: 185 })
  })

  it('returns an empty (unavailable) usage object when no session directory exists', () => {
    const usage = readLatestCodexUsage(worktreePath, 0)
    expect(usage).toEqual({})
  })

  it('returns an empty (unavailable) usage object when a session log has no token_count event', async () => {
    await writeSessionLog('2026/10/09', 'rollout-b.jsonl', [
      { type: 'session_meta', payload: { type: 'session_meta', cwd: worktreePath } },
      { type: 'event_msg', payload: { type: 'agent_message' } }
    ])

    const usage = readLatestCodexUsage(worktreePath, 0)

    expect(usage).toEqual({})
  })

  it('ignores session logs modified before the given time window', async () => {
    await writeSessionLog('2026/10/09', 'rollout-old.jsonl', [
      { type: 'session_meta', payload: { type: 'session_meta', cwd: worktreePath } },
      {
        type: 'event_msg',
        payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 999, output_tokens: 999 } } }
      }
    ])

    // A sinceMs far in the future means this run's own log couldn't possibly
    // have been written yet — the old file must not be picked up.
    const usage = readLatestCodexUsage(worktreePath, Date.now() + 1000 * 60 * 60 * 24)

    expect(usage).toEqual({})
  })

  it('prefers the session log whose recorded cwd matches, among multiple candidates', async () => {
    await writeSessionLog('2026/10/09', 'rollout-other-cwd.jsonl', [
      { type: 'session_meta', payload: { type: 'session_meta', cwd: 'c:/some/other/project' } },
      {
        type: 'event_msg',
        payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1, output_tokens: 1 } } }
      }
    ])
    await writeSessionLog('2026/10/09', 'rollout-matching-cwd.jsonl', [
      { type: 'session_meta', payload: { type: 'session_meta', cwd: worktreePath } },
      {
        type: 'event_msg',
        payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 42, output_tokens: 7 } } }
      }
    ])

    const usage = readLatestCodexUsage(worktreePath, 0)

    expect(usage.inputTokens).toBe(42)
    expect(usage.outputTokens).toBe(7)
  })
})
