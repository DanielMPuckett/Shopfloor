/** Test helper: returns `value`, or fails the test clearly if it is missing. */
export function defined<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected a value, but got ' + String(value))
  return value
}
