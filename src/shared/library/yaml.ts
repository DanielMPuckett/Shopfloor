import { Document, isMap, isScalar, isSeq, visit, type Node } from 'yaml'

/** Numbers and words, such as a position, or a list of positions such as the corners of a line. */
const isRow = (node: unknown): boolean => isScalar(node) || (isSeq(node) && node.items.every((item) => isScalar(item) || (isSeq(item) && item.items.every(isScalar))))

/**
 * Puts each pin, line and other small thing on one line of its own, so that a file stays short and Git
 * shows what really changed.
 */
export function compact<T>(node: T): T {
  if (isSeq(node)) {
    if (isRow(node)) node.flow = true
    for (const item of node.items) {
      if (isMap(item) && item.items.every(({ value }) => isRow(value))) {
        item.flow = true
        // Text of several lines, or with a colon at its end, can't be read back from one line without quotes
        for (const { value } of item.items) if (isScalar(value) && typeof value.value === 'string' && /[\r\n]|:$/.test(value.value)) value.type = 'QUOTE_DOUBLE'
      } else compact(item)
    }
  } else if (isMap(node)) {
    for (const { value } of node.items) compact(value)
  }
  return node
}


/** The text of a file. The same content always gives the same text. `lines` names what gets a line for each thing in it. */
export function yamlText(content: unknown, { lines = [] }: { lines?: string[] } = {}): string {
  const document = new Document(content, { aliasDuplicateObjects: false })
  compact(document.contents)
  visit(document, {
    Pair: (_, { key, value }) => {
      if (!isScalar(key) || !lines.includes(String(key.value))) return
      if (isSeq(value)) value.flow = false
      else if (isMap(value)) for (const { value: each } of value.items) if (isMap(each)) each.flow = true
    }
  })
  return print(document)
}

/** The content as a part of another file. */
export const yamlNode = (document: Document.Parsed | Document, content: unknown): Node => compact(document.createNode(content, { aliasDuplicateObjects: false }))

export const print = (document: Document.Parsed | Document): string => document.toString({ lineWidth: 0, flowCollectionPadding: false })
