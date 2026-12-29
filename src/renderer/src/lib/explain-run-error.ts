export interface ExplainedError {
  /** What went wrong, and what to do about it. */
  summary: string
  /** The message as it arrived, when the summary says it differently. */
  detail: string | null
}

/** Puts a run's error in plain words. An error we don't recognise is shown as it is. */
export function explainRunError(error: string): ExplainedError {
  const model = /model '([^']+)' not found/.exec(error)?.[1]
  if (model != null) {
    return {
      summary: `The model “${model}” isn't installed. Choose another model for the step, or run: ollama pull ${model}`,
      detail: error
    }
  }
  if (/ECONNREFUSED|fetch failed|ENOTFOUND/.test(error)) {
    return { summary: "Couldn't reach the model provider. Check that it is running, then run the task again.", detail: error }
  }
  const command = /^Command "(.+)" exited with code (\d+)/.exec(error)
  if (command != null) {
    return { summary: `The command “${command[1]}” failed (exit ${command[2]}).`, detail: null }
  }
  // Providers answer with JSON; the sentence inside it is the part worth reading.
  const message = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(error)?.[1] ?? /"error"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(error)?.[1]
  if (message != null) return { summary: `The model provider said: ${message}`, detail: error }
  return { summary: error, detail: null }
}
