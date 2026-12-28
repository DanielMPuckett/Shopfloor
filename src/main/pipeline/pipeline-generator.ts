// M2-06: generates a graph pipeline from a plain-English description via the
// existing provider plumbing (no new provider abstraction — reuses
// `providerRegistry`, the same registry `grading-engine.ts`'s `gradeRun` and
// `critic-agent.ts`'s `generateChallenge` already call for a structured-JSON
// style response). The model's output is never trusted as-is: it's decoded
// through the exact same `decodeNode`/`decodeEdge`/`decodeEntryPoint`/
// `validateGraphEdges` path hand-authored YAML goes through
// (`src/shared/pipeline-graph.ts`), plus a couple of generation-specific
// sanity checks below. Every failure mode (no provider configured, the call
// throwing/timing out, the output failing validation) is caught here and
// turned into a `{ ok: false, message }` result — this function never
// throws and never returns something that could crash or block the caller.
import { missingProviderMessage } from '../providers/missing-provider'
import { providerRegistry } from '../providers/registry'
import { parseStep } from '../yaml/parser'
import {
  decodeNode,
  decodeEdge,
  decodeEntryPoint,
  validateGraphEdges,
  IncompatiblePortTypesError
} from '../../shared/pipeline-graph'
import type { Edge, EntryPoint, GraphNode } from '../../shared/pipeline-types'
import type { GeneratePipelineResult } from '../../shared/ipc-types'

const SYSTEM_PROMPT = `You design pipelines for an AI coding automation tool called Shopfloor. Given a plain-English
description of a workflow, return a graph-shaped pipeline as JSON — nothing else, no prose, no markdown fences.

Return exactly this shape:
{
  "nodes": [
    {
      "id": string (unique, e.g. "node-1"),
      "name": string (short, human-readable),
      "step": { "type": "invoke-model", "name": string, "model": string (e.g. "anthropic/claude-sonnet-5-5"), "system_prompt"?: string }
            | { "type": "run-shell", "name": string, "command": string }
            | { "type": "run-tests", "name": string, "command"?: string }
            | { "type": "human-gate", "name": string, "prompt"?: string }
            | { "type": "custom", "name": string, "exec": string },
      "inputPorts": [{ "id": string, "type": "any", "minItems": number, "maxItems": null, "allowsMixedTypes": true }],
      "outputPorts": [{ "id": string, "type": "any", "minItems": 0, "maxItems": null, "allowsMixedTypes": true }],
      "rules": []
    }
  ],
  "edges": [{ "id": string, "sourceNodeId": string, "sourcePortId": string, "targetNodeId": string, "targetPortId": string }],
  "entryPoints": [{ "id": string, "kind": "manual", "targetNodeId": string }]
}

Rules:
- Every node needs exactly one input port named "in" and one output port named "out", unless it genuinely joins
  multiple upstream branches (then give it minItems >= 2 on "in" and route every contributing edge's target port to "in").
- The very first node(s) in the graph (nothing feeds them) must have "in" minItems: 0.
- Every node must be reachable from at least one entry point.
- Keep it to the smallest graph that reasonably captures the description — don't invent steps it didn't ask for.`

function buildMessages(description: string): string {
  return description
}

/** Picks the first registered provider name a model string like "anthropic/claude-sonnet-5-5" names. */
function providerNameFromModel(model: string): string {
  return model.includes('/') ? model.slice(0, model.indexOf('/')) : model
}

export async function generatePipelineFromDescription(
  description: string,
  model: string
): Promise<GeneratePipelineResult> {
  try {
    const onlineName = providerNameFromModel(model)
    // Same "is this provider actually usable right now" check
    // `critic-agent.ts`'s `generateChallenge` already uses — reading the
    // registry's cached ping status rather than placing a second real call
    // just to check configuration.
    const online = providerRegistry.getStatuses().find((s) => s.name === onlineName)?.online ?? false
    if (!online) {
      return {
        ok: false,
        message: `No "${onlineName}" provider is configured — build the pipeline manually instead.`
      }
    }
    const provider = providerRegistry.get(onlineName)
    if (provider == null) {
      return { ok: false, message: `${missingProviderMessage(onlineName)} — build the pipeline manually instead.` }
    }

    let raw = ''
    for await (const msg of provider.execute(
      {
        type: 'invoke-model',
        name: 'pipeline-generation',
        model,
        system_prompt: SYSTEM_PROMPT
      },
      {
        taskTitle: 'Generate a pipeline from a description',
        taskDescription: buildMessages(description),
        runId: 'pipeline-generation',
        worktreePath: process.cwd(),
        portEnv: {}
      }
    )) {
      if (msg.type === 'token') raw += msg.content
    }

    const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim()
    const parsed = JSON.parse(cleaned) as { nodes?: unknown[]; edges?: unknown[]; entryPoints?: unknown[] }

    if (!Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
      return { ok: false, message: 'The model did not return a usable pipeline — build the pipeline manually instead.' }
    }

    const nodes: GraphNode[] = parsed.nodes.map((n) => decodeNode(n, parseStep))
    const edges: Edge[] = Array.isArray(parsed.edges) ? parsed.edges.map((e) => decodeEdge(e)) : []
    const entryPoints: EntryPoint[] = Array.isArray(parsed.entryPoints)
      ? parsed.entryPoints.map((e) => decodeEntryPoint(e))
      : []

    // Generation-specific sanity checks, ahead of the shared
    // `validateGraphEdges` pass below: `decodeNode` never throws on
    // malformed input, it just defaults missing fields to '' — so an empty
    // or duplicate id here means the model's JSON didn't actually match the
    // requested shape, not a real pipeline.
    const nodeIds = new Set(nodes.map((n) => n.id))
    if (nodes.some((n) => n.id === '') || nodeIds.size !== nodes.length) {
      return { ok: false, message: 'The model returned malformed node ids — build the pipeline manually instead.' }
    }
    if (entryPoints.length === 0) {
      return { ok: false, message: 'The model returned no entry point — build the pipeline manually instead.' }
    }
    for (const entryPoint of entryPoints) {
      if (!nodeIds.has(entryPoint.targetNodeId)) {
        return {
          ok: false,
          message: 'The model returned an entry point targeting an unknown node — build the pipeline manually instead.'
        }
      }
    }

    // Same data-layer edge/port validation hand-authored YAML goes through
    // (`src/shared/pipeline-graph.ts`) — never trust the model's output as-is.
    validateGraphEdges(nodes, edges)

    return {
      ok: true,
      pipeline: { steps: nodes.map((n) => n.step), nodes, edges, entryPoints }
    }
  } catch (err) {
    const detail =
      err instanceof IncompatiblePortTypesError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err)
    return { ok: false, message: `Pipeline generation failed (${detail}) — build the pipeline manually instead.` }
  }
}
