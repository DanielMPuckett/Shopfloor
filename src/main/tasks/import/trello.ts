import { z } from 'zod'
import type { FieldKind } from '../../../shared/board'
import { countOf, type Found, type FoundTask } from './found'

const id = z.string()
const maybe = <T extends z.ZodTypeAny>(list: T): z.ZodDefault<z.ZodArray<T>> => z.array(list).default([])
const board = z.object({
  id: id.optional(),
  name: z.string().default('Trello'),
  lists: z.array(z.object({ id, name: z.string(), closed: z.boolean().nullish(), pos: z.number().default(0) })),
  cards: z.array(z.object({
    id, name: z.string(), desc: z.string().nullish(), idList: id, closed: z.boolean().nullish(), pos: z.number().default(0), due: z.string().nullish(),
    labels: maybe(z.object({ name: z.string().nullish(), color: z.string().nullish() })),
    idMembers: maybe(id),
    attachments: maybe(z.object({ name: z.string().nullish(), url: z.string().nullish() })),
    customFieldItems: maybe(z.object({ idCustomField: id, idValue: id.nullish(), value: z.object({ text: z.string(), number: z.string(), date: z.string(), checked: z.string() }).partial().nullish() }))
  })),
  checklists: maybe(z.object({ idCard: id, name: z.string().default(''), pos: z.number().default(0), checkItems: maybe(z.object({ name: z.string(), state: z.string().nullish(), pos: z.number().default(0) })) })),
  members: maybe(z.object({ id, fullName: z.string().nullish(), username: z.string().nullish() })),
  customFields: maybe(z.object({ id, name: z.string(), type: z.string(), options: z.array(z.object({ id, value: z.object({ text: z.string() }).partial() })).nullish() })),
  actions: maybe(z.object({ type: z.string(), date: z.string().default(''), data: z.object({ text: z.string().optional(), card: z.object({ id }).optional() }).passthrough().default({}), memberCreator: z.object({ fullName: z.string().nullish() }).nullish() }))
})

const byPos = <T extends { pos: number }>(list: readonly T[]): T[] => [...list].sort((a, b) => a.pos - b.pos)
const CUSTOM: Record<string, FieldKind> = { text: 'text', number: 'number', date: 'date', list: 'choice', checkbox: 'choice' }
/** Trello puts no more of a board's past in a file. */
const MOST_ACTIONS = 1000

/** The file that Trello makes with Menu, Print, export, and share, Export as JSON. */
export function readTrello(text: string): Found {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    // Said below, as with any other file that isn't one
  }
  const parsed = board.safeParse(json)
  if (!parsed.success) throw new Error('This JSON file is not a board from Trello. In Trello, open the board’s menu and choose “Print, export, and share”, then “Export as JSON”.')
  const { name, lists, cards, checklists, members, customFields, actions, ...rest } = parsed.data
  const open = byPos(lists.filter((l) => l.closed !== true))
  const names = new Map(open.map((l) => [l.id, l.name]))
  const people = new Map(members.map((m) => [m.id, m.fullName ?? m.username ?? 'Somebody']))
  const kept = open.flatMap((list) => byPos(cards.filter((c) => c.idList === list.id && c.closed !== true)))
  const fieldName = new Map(customFields.map((f) => [f.id, f]))

  const comments = new Map<string, string[]>()
  // The newest is first in the file
  for (const { type, date, data, memberCreator } of actions.toReversed()) {
    if (type !== 'commentCard' || data.text == null || data.card == null) continue
    comments.set(data.card.id, [...(comments.get(data.card.id) ?? []), `${[memberCreator?.fullName, date.slice(0, 10)].filter(Boolean).join(', ')}: ${data.text}`])
  }

  const tasks = kept.map((card): FoundTask => {
    const own = byPos(checklists.filter((c) => c.idCard === card.id))
    const files = card.attachments.flatMap((a) => (a.url != null ? [a.name != null && a.name !== a.url ? `${a.name}: ${a.url}` : a.url] : []))
    const custom = card.customFieldItems.flatMap(({ idCustomField, idValue, value }) => {
      const field = fieldName.get(idCustomField)
      const words = idValue != null ? field?.options?.find((o) => o.id === idValue)?.value.text : (value?.text ?? value?.number ?? value?.date ?? (value?.checked === 'true' ? 'Yes' : undefined))
      return field != null && words != null ? [[field.name, [words]] as const] : []
    })
    return {
      key: card.id,
      title: card.name.trim() === '' ? 'Card without a title' : card.name,
      description: [card.desc ?? '', files.length > 0 ? `Attachments\n\n${files.join('\n')}` : ''].filter((t) => t.trim() !== '').join('\n\n'),
      stage: names.get(card.idList) ?? '',
      // With several lists, each says which it was in
      doneWhen: own.flatMap((list) => byPos(list.checkItems).map((item) => ({ text: own.length > 1 && list.name !== '' ? `${list.name}: ${item.name}` : item.name, ...(item.state === 'complete' ? { done: true } : {}) }))).filter((d) => d.text.trim() !== ''),
      fields: {
        Labels: card.labels.flatMap((l) => (l.name != null && l.name !== '' ? [l.name] : l.color != null ? [l.color] : [])),
        ...(card.due != null ? { Due: [card.due] } : {}),
        People: card.idMembers.flatMap((m) => people.get(m) ?? []),
        ...Object.fromEntries(custom)
      },
      comments: comments.get(card.id) ?? [],
      links: []
    }
  })

  const has = (field: string): boolean => tasks.some((t) => (t.fields[field] ?? []).length > 0)
  const standard: Found['fields'] = [{ name: 'Labels', kind: 'labels' }, { name: 'Due', kind: 'date' }, { name: 'People', kind: 'labels' }]
  const archived = cards.length - kept.length
  const files = kept.reduce((n, c) => n + c.attachments.length, 0)
  return {
    from: 'Trello',
    source: `trello:${rest.id ?? name}`,
    stages: open.map((l) => l.name),
    fields: [...standard, ...customFields.map((f) => ({ name: f.name, kind: CUSTOM[f.type] ?? 'text' }))].filter((f) => has(f.name)),
    tasks,
    leftOut: [
      ...(archived > 0 ? [`${countOf(archived, 'card')} that ${archived === 1 ? 'is' : 'are'} archived`] : []),
      ...(files > 0 ? [`${countOf(files, 'attached file')}. The addresses go into the descriptions`] : []),
      ...(actions.length >= MOST_ACTIONS ? ['Older comments. Trello puts only the last 1,000 events in a file'] : [])
    ]
  }
}
