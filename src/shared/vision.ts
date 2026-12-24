// Pure capability check — unknown/unlisted models are conservatively treated
// as non-vision, so an attached image falls back to OCR-extracted text (see
// src/main/ocr/extract-text.ts) rather than being sent to a model that can't
// understand it. Shared between main (provider execution) and renderer (the
// pipeline editor's vision/OCR routing indicator) so both sides agree on
// which models support vision.

const VISION_CAPABLE_MODELS = new Set<string>([
  // Every current Claude model is vision-capable.
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
  'claude-sonnet-4-6',
  'claude-haiku-4-6',
  // Vision-tuned Ollama models.
  'llava',
  'llava:7b',
  'llava:13b',
  'llava:34b',
  'bakllava'
])

function stripProviderPrefix(model: string): string {
  const slashIndex = model.indexOf('/')
  return slashIndex === -1 ? model : model.slice(slashIndex + 1)
}

export function supportsVision(model: string): boolean {
  return VISION_CAPABLE_MODELS.has(stripProviderPrefix(model))
}
