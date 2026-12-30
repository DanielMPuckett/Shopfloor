import type { Task } from '@shared/ipc-types'
import { defineLesson } from './lesson'

/** What the Board hands over. */
export interface WorkBoardState {
  tasks: readonly Task[]
}

const before = (start: WorkBoardState, task: Task): Task | undefined => start.tasks.find((t) => t.id === task.id)

export const workBoardFirstTask = defineLesson<WorkBoardState>({
  id: 'work-board-first-task',
  tool: 'work-board-and-backlog',
  title: 'Follow a task across the Board',
  level: 'beginner',
  minutes: 3,
  steps: [
    {
      title: 'What the Board shows',
      text: 'Every card is a task: one thing you want done in this project. The columns say how far it is. New work waits in Backlog. Shopfloor moves a card by itself when a pipeline works on it, and puts it in Needs you when it has a question.'
    },
    {
      title: 'Add a task',
      text: 'Type "Write a greeting" in the New task field at the top of Backlog, and press Enter.',
      hint: 'Waiting for a new card',
      done: (now, start) => now.tasks.some((task) => before(start, task) == null)
    },
    {
      title: 'Say when it is done',
      text: 'A title alone leaves people and agents guessing. Open the card, write in its description what must be true when the task is done, and choose Save.',
      hint: 'Waiting for a new description',
      done: (now, start) => now.tasks.some((task) => task.description.trim() !== '' && task.description !== (before(start, task)?.description ?? ''))
    },
    {
      title: 'Move the card',
      text: 'You can move a card yourself when you did the work by hand. Drag yours to Done. Dropping a card on Running is different: that asks which pipeline to start.',
      hint: 'Waiting for a card to reach Done',
      done: (now, start) => now.tasks.some((task) => task.stage === 'done' && before(start, task)?.stage !== 'done')
    },
    {
      title: 'Tasks and the other tools',
      text: 'What other tools find or make can be attached to a task with Send to, and a run takes it along. In a pipeline, the step "Check that a task is ready" stops a run whose task does not say when it is done.'
    }
  ]
})
