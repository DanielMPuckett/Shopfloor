/** Why a model can't be used, for a name that no provider has. */
export function missingProviderMessage(name: string): string {
  return name === 'cursor'
    ? 'Cursor is now Grok Build. Change the model from "cursor" to "grok" here, and set up Grok Build under Settings'
    : `Unknown provider "${name}"`
}
