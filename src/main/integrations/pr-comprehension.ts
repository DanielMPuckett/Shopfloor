// M3-09: PR comprehension gate. At the "Full" explanation level
// (experienceLevel === 'new' — there is no literal 'full' value anywhere in
// this codebase, see ProjectSetupWizard.tsx's EXPERIENCE_LEVELS), approving a
// PR requires answering a short multiple-choice comprehension question about
// its diff first.
//
// Placed alongside `github.ts` rather than under `pipeline/` because it
// operates on a GitHub PR diff specifically (via `github.ts`'s own
// `getPullRequestDiff`), not on a Shopfloor pipeline. Backend engineer's call
// per the M3-09 handoff, which left the location open.
//
// Same `providerRegistry` pattern as `pipeline/pipeline-generator.ts` and
// `library/content-assistant.ts`: never throws, always resolves an
// `{ ok, message }`-shaped result.
//
// Three open implementation decisions from the design pass
// (`.context/implementations/ux-designer-m3-phase-c3.md`), decided here:
//
// 1. Generation failure (no provider configured / call throws): hard-block,
//    same as a wrong answer — approving with zero comprehension check at the
//    Full level is worse than being stuck, matching the design prototype's
//    own assumption. There is no silent fallback to a plain approve.
// 2. Retry after a wrong answer: regenerate a fresh question rather than
//    re-asking the same one (the design flagged this as preferable, to stop
//    someone pattern-matching the right choice after missing once). This is
//    why grading happens here rather than client-side off a question the
//    renderer already holds: once an answer is checked, this module forgets
//    it, and the renderer must request a new question to retry.
// 3. Multiple-choice, graded server-side: unambiguous to grade, and keeping
//    `correctId` out of the IPC payload (see `ipc-types.ts`) means the
//    renderer never has direct access to the answer it's supposed to be
//    reasoning toward.
import { missingProviderMessage } from '../providers/missing-provider'
import { providerRegistry } from '../providers/registry'
import { getPullRequestDiff, type GithubPullRequestFile } from './github'
import type {
  CheckPrComprehensionAnswerResult,
  GeneratePrComprehensionQuestionResult,
  PrComprehensionQuestion
} from '../../shared/ipc-types'

// Holds the correct choice id for each question currently awaiting an
// answer, keyed by questionId. Entries are removed as soon as they're
// checked (right or wrong) — a wrong answer means the renderer requests a
// fresh question (decision #2 above), so no questionId is ever checked
// twice. An abandoned approval attempt (user picks a different PR, closes
// the panel) leaves its entry here for the life of the process; this is a
// known, accepted gap — see the implementation summary's "Known gaps".
const pendingAnswers = new Map<string, string>()

/** Picks the first registered provider name a model string like "anthropic/claude-sonnet-5-5" names. */
function providerNameFromModel(model: string): string {
  return model.includes('/') ? model.slice(0, model.indexOf('/')) : model
}

// Diff patches can be large; bound what actually goes into the prompt so a
// big PR doesn't blow out the context window or the request itself. 20 files
// / ~12k characters is generous for "one comprehension question" while still
// being a hard ceiling.
function summarizeDiffForPrompt(files: GithubPullRequestFile[]): string {
  return files
    .slice(0, 20)
    .map(
      (f) =>
        `--- ${f.filename} (${f.status}, +${f.additions}/-${f.deletions}) ---\n${f.patch ?? '(no patch available for this file)'}`
    )
    .join('\n\n')
    .slice(0, 12000)
}

const SYSTEM_PROMPT = `You write a single short reading-comprehension question that checks whether someone actually
understood a pull request's diff before approving it. Return ONLY JSON, no prose, no markdown fences, exactly
this shape:
{
  "prompt": string (one question about what the diff actually does or changes),
  "choices": [{ "id": "a", "text": string }, { "id": "b", "text": string }, { "id": "c", "text": string }],
  "correctId": "a" | "b" | "c"
}
Always return exactly 3 choices. Make the wrong choices plausible, not absurd, so the question actually tests
comprehension rather than elimination.`

export async function generatePrComprehensionQuestion(
  repo: string,
  prNumber: number,
  prTitle: string,
  model: string
): Promise<GeneratePrComprehensionQuestionResult> {
  try {
    const onlineName = providerNameFromModel(model)
    // Same "is this provider actually usable right now" check
    // `generatePipelineFromDescription`/`suggestLibraryContent` already use.
    const online = providerRegistry.getStatuses().find((s) => s.name === onlineName)?.online ?? false
    if (!online) {
      return { ok: false, message: `No "${onlineName}" provider is configured — approval stays blocked.` }
    }
    const provider = providerRegistry.get(onlineName)
    if (provider == null) {
      return { ok: false, message: `${missingProviderMessage(onlineName)} — approval stays blocked.` }
    }

    const files = await getPullRequestDiff(repo, prNumber)
    if (files.length === 0) {
      return { ok: false, message: 'This pull request has no diff to ask about — approval stays blocked.' }
    }

    const taskDescription = `PR #${prNumber}: ${prTitle}\n\n${summarizeDiffForPrompt(files)}`

    let raw = ''
    for await (const msg of provider.execute(
      {
        type: 'invoke-model',
        name: 'pr-comprehension-question',
        model,
        system_prompt: SYSTEM_PROMPT
      },
      {
        taskTitle: 'Generate a PR comprehension question',
        taskDescription,
        runId: 'pr-comprehension-question',
        worktreePath: process.cwd(),
        portEnv: {}
      }
    )) {
      if (msg.type === 'token') raw += msg.content
    }

    // Models sometimes wrap JSON in a markdown fence anyway — same strip as
    // `generatePipelineFromDescription`/`generateChallenge`.
    const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim()
    const parsed = JSON.parse(cleaned) as {
      prompt?: string
      choices?: Array<{ id?: string; text?: string }>
      correctId?: string
    }

    if (
      typeof parsed.prompt !== 'string' ||
      parsed.prompt.trim() === '' ||
      !Array.isArray(parsed.choices) ||
      typeof parsed.correctId !== 'string'
    ) {
      return { ok: false, message: 'The model did not return a usable question — approval stays blocked.' }
    }

    const choices = parsed.choices
      .filter(
        (c): c is { id: string; text: string } =>
          typeof c.id === 'string' && c.id.trim() !== '' && typeof c.text === 'string' && c.text.trim() !== ''
      )
      .map((c) => ({ id: c.id, text: c.text }))

    if (choices.length < 2 || !choices.some((c) => c.id === parsed.correctId)) {
      return { ok: false, message: 'The model returned a malformed question — approval stays blocked.' }
    }

    const questionId = crypto.randomUUID()
    pendingAnswers.set(questionId, parsed.correctId)

    const question: PrComprehensionQuestion = { questionId, prompt: parsed.prompt, choices }
    return { ok: true, question }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    return { ok: false, message: `Question generation failed (${detail}) — approval stays blocked.` }
  }
}

export function checkPrComprehensionAnswer(questionId: string, choiceId: string): CheckPrComprehensionAnswerResult {
  const correctId = pendingAnswers.get(questionId)
  if (correctId == null) {
    return { ok: false, message: 'This question has expired — generate a new one before answering.' }
  }
  // Consumed on every check, right or wrong (decision #2: a wrong answer
  // always leads to a fresh `generatePrComprehensionQuestion` call from the
  // renderer, never a re-check of the same questionId).
  pendingAnswers.delete(questionId)
  return { ok: true, correct: choiceId === correctId }
}
