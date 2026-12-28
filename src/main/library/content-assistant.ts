// M2-10: the library editor's writing assistant. Reuses the exact same
// provider plumbing `pipeline-generator.ts`'s `generatePipelineFromDescription`
// already goes through (no new provider abstraction) — the only difference is
// the output shape: a plain proposed content string instead of structured
// JSON, since skills/prompts/personas are freeform prose at the storage layer
// (`library-service.ts`), not structured data.
//
// This function never throws and never returns something that could crash or
// silently apply itself — it only ever *proposes* content. The approval gate
// (apply vs. discard) lives entirely in the renderer; nothing here touches
// `library-service.ts`.
import { missingProviderMessage } from '../providers/missing-provider'
import { providerRegistry } from '../providers/registry'
import type { LibraryItemKind, SuggestLibraryContentResult } from '../../shared/ipc-types'

const KIND_DESCRIPTION: Record<LibraryItemKind, string> = {
  skill: 'a reusable "skill" entry that tells an AI coding agent when to reach for it and what to do',
  rule: 'a structured authoring rule (note: rules normally go through their own M1 authoring flow, not this assistant)',
  prompt: 'the literal prompt text that gets sent to a model',
  persona: "a persona describing an AI agent's voice and tone",
  tool: 'a tool entry describing an external tool and how to use it'
}

/** Picks the first registered provider name a model string like "anthropic/claude-sonnet-5-5" names. */
function providerNameFromModel(model: string): string {
  return model.includes('/') ? model.slice(0, model.indexOf('/')) : model
}

export async function suggestLibraryContent(
  kind: LibraryItemKind,
  currentContent: string,
  instruction: string,
  model: string
): Promise<SuggestLibraryContentResult> {
  try {
    const onlineName = providerNameFromModel(model)
    // Same "is this provider actually usable right now" check
    // `generatePipelineFromDescription`/`generateChallenge` already use.
    const online = providerRegistry.getStatuses().find((s) => s.name === onlineName)?.online ?? false
    if (!online) {
      return { ok: false, message: `No "${onlineName}" provider is configured — edit the content manually instead.` }
    }
    const provider = providerRegistry.get(onlineName)
    if (provider == null) {
      return { ok: false, message: `${missingProviderMessage(onlineName)} — edit the content manually instead.` }
    }

    const systemPrompt = `You help a developer write ${KIND_DESCRIPTION[kind] ?? 'library content'} for an AI coding
automation tool called Shopfloor. Return ONLY the proposed content text — no prose, no markdown fences, no
explanation of what changed, no preamble like "Here's the revised version:".`

    const taskDescription =
      currentContent.trim() === ''
        ? `There is no content yet. Draft it based on this description: ${instruction}`
        : `Current content:\n${currentContent}\n\nRequested change: ${instruction}`

    let raw = ''
    for await (const msg of provider.execute(
      {
        type: 'invoke-model',
        name: 'library-content-suggestion',
        model,
        system_prompt: systemPrompt
      },
      {
        taskTitle: 'Suggest library content',
        taskDescription,
        runId: 'library-content-suggestion',
        worktreePath: process.cwd(),
        portEnv: {}
      }
    )) {
      if (msg.type === 'token') raw += msg.content
    }

    // Models sometimes wrap plain-text output in a markdown fence anyway —
    // strip it the same way `generatePipelineFromDescription` strips fenced
    // JSON, for the same reason (never trust the model's formatting as-is).
    const cleaned = raw.replace(/^```(?:\w+)?\n?/, '').replace(/\n?```$/, '').trim()

    if (cleaned === '') {
      return { ok: false, message: 'The model returned an empty suggestion — edit the content manually instead.' }
    }

    return { ok: true, content: cleaned }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    return { ok: false, message: `Suggestion failed (${detail}) — edit the content manually instead.` }
  }
}
