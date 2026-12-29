import { isNode, type Document } from 'yaml'

/** The line that `offset` is on, counted from 1. */
export function lineOfOffset(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length
}

/** The line where the value at `path` starts, or the closest part around it that is in the file. */
export function lineAt(text: string, doc: Document, path: Array<string | number>): number {
  for (let length = path.length; length > 0; length--) {
    const node = doc.getIn(path.slice(0, length), true)
    if (isNode(node) && node.range != null) return lineOfOffset(text, node.range[0])
  }
  return 1
}
