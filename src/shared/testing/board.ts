import type { BoardSetup } from '../board'

/** A board that nobody changed. */
export const plainBoard = (): BoardSetup => ({
  stages: [{ id: 'backlog', name: 'Backlog' }, { id: 'running', name: 'Running' }, { id: 'needs-you', name: 'Needs you' }, { id: 'in-review', name: 'In review' }, { id: 'done', name: 'Done' }],
  fields: [{ id: 'type', name: 'Type', kind: 'choice', options: ['Feature', 'Bug', 'Chore'] }],
  moves: { new: 'backlog', started: 'running', asks: 'needs-you', review: 'in-review', merged: 'done', passed: 'done', unchanged: 'needs-you', failed: 'needs-you', stopped: 'backlog' }
})
