/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import { arePortTypesCompatible, validateGraphEdges } from '@shared/pipeline-graph'
import { ITEM_TYPES } from '@components/items/itemTypes'
import { joinPorts, SHARED_TYPE, toolNode, toolsAccepting } from '@components/tools/toolInfo'
import { ALL_TOOLS } from '../toolDocs'
import RULES from '../../../../docs/tools/how-tools-work.md?raw'

const ids = new Set(ALL_TOOLS.map((t) => t.id))

describe('the tool documents', () => {
  it('are all found, each with its own name', () => {
    expect(ALL_TOOLS.length).toBeGreaterThanOrEqual(161)
    expect(ids.size).toBe(ALL_TOOLS.length)
  })

  it('only use item types that the shared rules list and the app can show', () => {
    const listed = new Set([...RULES.matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1]))
    const known = (type: string): boolean => type === 'any' || (listed.has(type) && type in ITEM_TYPES)
    const unknown = ALL_TOOLS.flatMap((t) => [...t.accepts, ...(t.produces ?? [])].filter((type) => !known(type)).map((type) => `${t.id}: ${type}`))
    expect(unknown).toEqual([])
    expect([...listed].filter((type) => !(type in ITEM_TYPES))).toEqual([])
  })

  it('say what each tool takes, makes and runs in a pipeline', () => {
    const incomplete = ALL_TOOLS.filter(
      (t) => t.accepts.length === 0 || t.produces?.length === 0 || !new RegExp(`^shopfloor tool ${t.id} [\\w-]+( --.+)?$`).test(t.command ?? '')
    )
    expect(incomplete.map((t) => t.id)).toEqual([])
  })

  it('only point to tools that exist', () => {
    expect(ALL_TOOLS.flatMap((t) => (t.worksWith ?? []).filter((id) => !ids.has(id)))).toEqual([])
  })
})

describe('any tool in a pipeline', () => {
  const nodes = ALL_TOOLS.map((t) => toolNode(t, t.id))

  it('can follow any other tool', () => {
    const apart: string[] = []
    for (const source of nodes) {
      for (const target of nodes) {
        const join = joinPorts(source, target)
        if (join == null || !arePortTypesCompatible(join.from.type, join.to.type)) apart.push(`${source.id} -> ${target.id}`)
      }
    }
    expect(apart).toEqual([])
  })

  it('is accepted by the pipeline checks', () => {
    const edges = nodes.slice(1).map((target, i) => {
      const join = joinPorts(nodes[i], target)
      return { id: `e${i}`, sourceNodeId: nodes[i].id, sourcePortId: join?.from.id ?? '', targetNodeId: target.id, targetPortId: join?.to.id ?? '' }
    })
    expect(() => validateGraphEdges(nodes, edges)).not.toThrow()
  })

  it('is joined by an item made for it before falling back to the task', () => {
    const node = (id: string): (typeof nodes)[number] => nodes.find((n) => n.id === id) as (typeof nodes)[number]
    expect(joinPorts(node('schematic-editor'), node('circuit-simulator'))?.from.type).toBe('circuit')
    expect(joinPorts(node('uptime-checks'), node('packet-analyzer'))?.from.type).toBe(SHARED_TYPE)
  })

  it('can be sent a task', () => {
    expect(toolsAccepting(SHARED_TYPE, ALL_TOOLS)).toHaveLength(ALL_TOOLS.length)
  })
})
