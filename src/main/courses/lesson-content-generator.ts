// M6-12: generates a lesson's content blocks from a plain-English
// description via the existing provider plumbing (no new provider
// abstraction — reuses `providerRegistry`, the same registry
// `pipeline-generator.ts`'s `generatePipelineFromDescription` and
// `grading-engine.ts`'s `gradeRun` already call for a structured-JSON style
// response). This literally mirrors `generatePipelineFromDescription`'s
// shape, not just its spirit: one free-text description + an optional
// "who is this for" field, never-throws-to-the-renderer, and the model's
// JSON output decoded into the SAME `LessonBlockInput[]` shape
// `lesson-content-service.ts`'s `saveLessonBlocks` already accepts — the
// draft opens directly into the existing manual editor, there's no separate
// draft type for the editor to convert.
import { missingProviderMessage } from '../providers/missing-provider'
import { providerRegistry } from '../providers/registry'
import type { GenerateLessonContentResult, LessonBlockInput, QuizQuestionInput } from '../../shared/ipc-types'

const SYSTEM_PROMPT = `You draft lesson content for a programming-course authoring tool called Shopfloor. Given a plain-English
description of what the lesson should teach (and optionally who it's for), return the lesson's content blocks as JSON —
nothing else, no prose, no markdown fences.

Return exactly this shape — a JSON array of blocks, in the order they should appear in the lesson:
[
  { "kind": "text", "textBody": string (markdown) },
  { "kind": "code-task" },
  {
    "kind": "quiz",
    "questions": [
      {
        "questionType": "multiple-choice",
        "prompt": string,
        "options": [{ "id": string, "text": string }, ...],
        "correctOptionId": string (must match one of options[].id)
      }
      |
      {
        "questionType": "open-ended",
        "prompt": string,
        "expectedAnswer": string (a rubric/expected-answer for grading, not shown to the learner)
      }
    ]
  }
]

Rules:
- A "code-task" block has no content of its own here — its actual task content is authored separately, in a
  dedicated editor. Just emit "kind": "code-task" with nothing else; never invent a "code" or "instructions" field.
- Keep it to a reasonable, focused lesson — a handful of blocks that actually cover the description, not padding.
- Every multiple-choice question's "correctOptionId" must reference one of its own "options" ids.`

function buildUserMessage(description: string, audience: string | undefined): string {
  return audience && audience.trim().length > 0
    ? `Lesson description: ${description}\n\nWho this is for: ${audience}`
    : `Lesson description: ${description}`
}

/** Picks the first registered provider name a model string like "anthropic/claude-sonnet-5-5" names. */
function providerNameFromModel(model: string): string {
  return model.includes('/') ? model.slice(0, model.indexOf('/')) : model
}

function isValidQuizQuestion(q: unknown): q is QuizQuestionInput {
  if (typeof q !== 'object' || q == null) return false
  const question = q as Record<string, unknown>
  if (question.questionType === 'multiple-choice') {
    if (typeof question.prompt !== 'string') return false
    if (!Array.isArray(question.options)) return false
    const options = question.options as unknown[]
    if (
      !options.every(
        (o) =>
          typeof o === 'object' &&
          o != null &&
          typeof (o as Record<string, unknown>).id === 'string' &&
          typeof (o as Record<string, unknown>).text === 'string'
      )
    ) {
      return false
    }
    return typeof question.correctOptionId === 'string'
  }
  if (question.questionType === 'open-ended') {
    return typeof question.prompt === 'string'
  }
  return false
}

function decodeBlock(raw: unknown): LessonBlockInput | null {
  if (typeof raw !== 'object' || raw == null) return null
  const block = raw as Record<string, unknown>

  if (block.kind === 'text') {
    return typeof block.textBody === 'string' ? { kind: 'text', textBody: block.textBody } : null
  }
  if (block.kind === 'code-task') {
    return { kind: 'code-task' }
  }
  if (block.kind === 'quiz') {
    const questions = Array.isArray(block.questions) ? block.questions : []
    if (!questions.every(isValidQuizQuestion)) return null
    return { kind: 'quiz', questions }
  }
  return null
}

export async function generateLessonContentFromDescription(
  description: string,
  audience: string | undefined,
  model: string
): Promise<GenerateLessonContentResult> {
  try {
    const onlineName = providerNameFromModel(model)
    // Same "is this provider actually usable right now" check
    // `generatePipelineFromDescription` already uses — reading the
    // registry's cached ping status rather than placing a second real call
    // just to check configuration.
    const online = providerRegistry.getStatuses().find((s) => s.name === onlineName)?.online ?? false
    if (!online) {
      return {
        ok: false,
        message: `No "${onlineName}" provider is configured — draft the lesson manually instead.`
      }
    }
    const provider = providerRegistry.get(onlineName)
    if (provider == null) {
      return { ok: false, message: `${missingProviderMessage(onlineName)} — draft the lesson manually instead.` }
    }

    let raw = ''
    for await (const msg of provider.execute(
      {
        type: 'invoke-model',
        name: 'lesson-content-generation',
        model,
        system_prompt: SYSTEM_PROMPT
      },
      {
        taskTitle: 'Draft lesson content from a description',
        taskDescription: buildUserMessage(description, audience),
        runId: 'lesson-content-generation',
        worktreePath: process.cwd(),
        portEnv: {}
      }
    )) {
      if (msg.type === 'token') raw += msg.content
    }

    const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim()
    const parsed = JSON.parse(cleaned) as unknown

    if (!Array.isArray(parsed) || parsed.length === 0) {
      return { ok: false, message: 'The model did not return any usable lesson content — draft the lesson manually instead.' }
    }

    const blocks: LessonBlockInput[] = []
    for (const rawBlock of parsed) {
      const block = decodeBlock(rawBlock)
      if (block == null) {
        return { ok: false, message: 'The model returned malformed lesson content — draft the lesson manually instead.' }
      }
      blocks.push(block)
    }

    return { ok: true, blocks }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    return { ok: false, message: `Lesson content generation failed (${detail}) — draft the lesson manually instead.` }
  }
}
