import type { BoardSetup } from '../board'

/** A board that nobody changed. */
export const plainBoard = (): BoardSetup => ({
  stages: [{ id: 'backlog', name: 'Backlog', limit: null, start: null }, { id: 'running', name: 'Running', limit: null, start: null }, { id: 'needs-you', name: 'Needs you', limit: null, start: null }, { id: 'in-review', name: 'In review', limit: null, start: null }, { id: 'done', name: 'Done', limit: null, start: null }],
  fields: [{ id: 'type', name: 'Type', kind: 'choice', options: ['Feature', 'Bug', 'Chore'] }],
  moves: { new: 'backlog', started: 'running', asks: 'needs-you', review: 'in-review', merged: 'done', passed: 'done', unchanged: 'needs-you', failed: 'needs-you', stopped: 'backlog' },
  sprints: []
})
