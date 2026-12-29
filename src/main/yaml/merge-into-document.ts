import { isDeepStrictEqual } from 'util'
import { isAlias, isMap, isScalar, isSeq, visit, type Document, type Node, type YAMLMap, type YAMLSeq } from 'yaml'

type Fields = Record<string, unknown>

function isFields(value: unknown): value is Fields {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

function identity(value: unknown): unknown {
  return isFields(value) ? (value['id'] ?? value['name']) : value
}

/** Puts the comments and blank line around `from` on the node that takes its place. */
export function moveComments(from: Node, to: Node): void {
  to.commentBefore = from.commentBefore
  to.comment = from.comment
  to.spaceBefore = from.spaceBefore
}

function replacement(doc: Document, old: Node, value: unknown): Node {
  const created = doc.createNode(value) as Node
  moveComments(old, created)
  return created
}

function mergeMap(doc: Document, map: YAMLMap, before: Fields, after: Fields): void {
  for (const key of Object.keys(before)) {
    if (!(key in after)) map.delete(key)
  }
  for (const [key, value] of Object.entries(after)) {
    if (isDeepStrictEqual(before[key], value)) continue
    const child = map.get(key, true) as Node | undefined
    map.set(key, child == null ? doc.createNode(value) : mergeIntoNode(doc, child, before[key], value))
  }
}

function mergeSeq(doc: Document, seq: YAMLSeq, before: unknown[], after: unknown[]): void {
  const left = before.map((value, index) => ({ value, node: seq.items[index] as Node }))
  seq.items = after.map((value) => {
    const index = left.findIndex((item) => isDeepStrictEqual(identity(item.value), identity(value)))
    if (index === -1) return doc.createNode(value)
    const [match] = left.splice(index, 1)
    return mergeIntoNode(doc, match.node, match.value, value)
  })
}

/**
 * Changes `node` from `before` to `after`, and leaves alone what is the same in both: comments,
 * layout, and fields that Shopfloor doesn't know. `before` is what Shopfloor read from the node.
 */
function mergeIntoNode(doc: Document, node: Node, before: unknown, after: unknown): Node {
  if (isDeepStrictEqual(before, after)) return node
  if (isMap(node) && isFields(before) && isFields(after)) {
    mergeMap(doc, node, before, after)
    return node
  }
  // An empty list is written as [], and new items would end up on that one line.
  if (isSeq(node) && node.items.length > 0 && Array.isArray(before) && Array.isArray(after) && after.length > 0) {
    if (node.items.length === before.length) {
      mergeSeq(doc, node, before, after)
      return node
    }
  }
  if (isScalar(node) && (after === null || typeof after !== 'object')) {
    node.value = after
    return node
  }
  return replacement(doc, node, after)
}

/** Like `mergeIntoNode`, for one map in the document. Its undefined fields count as missing. */
export function mergeIntoMap(doc: Document, map: YAMLMap, before: object, after: object): void {
  const plain = (value: object): Fields => JSON.parse(JSON.stringify(value)) as Fields
  mergeMap(doc, map, plain(before), plain(after))
}

/** True when parts of the node are shared through YAML anchors, so that one change could alter two places. */
export function hasSharedParts(node: Node): boolean {
  let found = false
  visit(node, {
    Node: (_key, child) => {
      if (!isAlias(child) && child.anchor == null) return undefined
      found = true
      return visit.BREAK
    }
  })
  return found
}
