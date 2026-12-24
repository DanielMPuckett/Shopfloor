// Pure capability check, same spirit as vision.ts's supportsVision — unknown/
// unlisted models are conservatively treated as non-tool-capable, since
// attaching tools to a model that can't call them should fail loudly rather
// than silently proceed without them.

const TOOL_CALLING_CAPABLE_OLLAMA_MODELS = new Set<string>([
  'llama3.1',
  'llama3.1:8b',
  'llama3.1:70b',
  'llama3.1:405b',
  'llama3.2',
  'llama3.2:1b',
  'llama3.2:3b',
  'mistral-nemo',
  'mistral',
  'mixtral',
  'qwen2.5',
  'qwen2.5-coder',
  'command-r',
  'command-r-plus',
  'firefunction-v2'
])

function stripProviderPrefix(model: string): string {
  const slashIndex = model.indexOf('/')
  return slashIndex === -1 ? model : model.slice(slashIndex + 1)
}

export function supportsToolCalling(model: string): boolean {
  return TOOL_CALLING_CAPABLE_OLLAMA_MODELS.has(stripProviderPrefix(model))
}
