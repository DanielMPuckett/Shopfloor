import type { Task } from '@shared/ipc-types'
import type { PipelineStep } from '@shared/pipeline-types'
import { withGraph } from '@shared/pipeline-graph'
import { defineLesson } from './lesson'

/** What the Board hands over. */
export interface WorkBoardState {
  tasks: readonly Task[]
  /** The practice pipeline of the second lesson is in the project. */
  hasPractice?: boolean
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

export const PRACTICE_PIPELINE = 'greeting'

/** Puts the practice pipeline in a project, unless it is there. It needs no AI and no account. */
export async function addPracticePipeline(projectPath: string): Promise<void> {
  const ast = await window.shopfloor.pipeline.load(projectPath)
  if (Object.hasOwn(ast.pipelines, PRACTICE_PIPELINE)) return
  const steps: PipelineStep[] = [
    { type: 'custom', name: 'is-it-ready', exec: 'shopfloor tool work-board-and-backlog check-ready' },
    // Slow enough to see the card move. Both kinds of shell know these commands
    { type: 'run-shell', name: 'greet', command: 'node -e "setTimeout(() => {}, 4000)" && echo Hello, welcome to my page > greeting.txt' }
  ]
  await window.shopfloor.pipeline.update(projectPath, { ...ast, pipelines: { ...ast.pipelines, [PRACTICE_PIPELINE]: withGraph({ steps }) } })
}

const isNew = (start: WorkBoardState, task: Task): boolean => before(start, task) == null
const hasOpenLink = (task: Task): boolean => task.links?.some((l) => l.kind === 'blocked-by') === true
const isReady = (task: Task): boolean => task.description.trim() !== '' && (task.doneWhen ?? []).length > 0

export const workBoardSplitGoal = defineLesson<WorkBoardState>({
  id: 'work-board-split-goal',
  tool: 'work-board-and-backlog',
  title: 'Split a goal and finish its first task',
  level: 'beginner',
  minutes: 10,
  steps: [
    {
      title: 'A goal is too big to start',
      text: 'Say you want a web page that welcomes your visitors. Where do you begin? A goal like that has several jobs in it. People and AI agents both do better with one small job at a time, because you can see when it is finished. So the first thing to do with a goal is to split it.'
    },
    {
      title: 'Split it into three tasks',
      text: 'Add these tasks at the top of Backlog, one after the other: "Look at the page on a phone", "Make the page", and "Write the greeting". Each is one job that you could finish in a day. A new task goes on top, so the first job is now at the top.',
      hint: 'Waiting for three new tasks',
      done: (now, start) => now.tasks.filter((task) => isNew(start, task)).length >= 3
    },
    {
      title: 'Say what has to wait',
      text: 'You can’t make the page before you know what it says. Open "Make the page". Go down to Linked tasks. It says "Is blocked by" there already, so choose "Write the greeting" next to it, then Add link, and close the window. The card now says what it waits for.',
      hint: 'Waiting for a task that is blocked by another',
      done: (now, start) => now.tasks.some((task) => hasOpenLink(task) && (before(start, task)?.links ?? []).length < (task.links ?? []).length)
    },
    {
      title: 'Say when it is finished',
      text: 'Open "Write the greeting". In Description, write "Visitors read a friendly line first". Under Done when, write something that anybody can check: "greeting.txt says hello". Then choose Save. A good check is either true or not. "The greeting is nice" is not one.',
      hint: 'Waiting for a description and a check',
      done: (now) => now.tasks.some(isReady)
    },
    {
      title: 'Get a pipeline',
      text: 'A pipeline does the work, step by step. The button adds a small one to this project, called greeting. It first checks that the task says enough, and then writes greeting.txt. It uses no AI, so it costs nothing. You find it under Pipelines, and can delete it there after the lesson.',
      make: 'Add the pipeline',
      hint: 'Waiting for the pipeline',
      done: (now) => now.hasPractice === true
    },
    {
      title: 'Start one task',
      text: 'Open "Write the greeting" again. At the bottom, choose the greeting pipeline, and then Start. Look at the card: it goes to Running, and you didn’t move it.',
      hint: 'Waiting for a run',
      done: (now, start) => now.tasks.some((task) => task.started && (before(start, task)?.started !== true || before(start, task)?.updatedAt !== task.updatedAt))
    },
    {
      title: 'Watch it move by itself',
      text: 'The run takes a few seconds. When it is over, the card leaves Running by itself. Because the run made a file, it goes to In review: somebody should look before it counts. If the card goes to Needs you instead, open it to see why. Most often the task had no description or no check yet.',
      hint: 'Waiting for the run to pass',
      done: (now) => now.tasks.some((task) => isReady(task) && task.started && task.status === 'done')
    },
    {
      title: 'Check it, then finish it',
      text: 'Open the card to see the run and the change it made: your check asks for a file that says hello. If it does, go back to the Board, choose Details in the card’s menu, tick your check under Done when, and save. Then move the card to Done. As long as a check is open, Shopfloor asks before it lets a card go there.',
      hint: 'Waiting for a task in Done with every check ticked',
      done: (now) => now.tasks.some((task) => task.stage === 'done' && (task.doneWhen ?? []).length > 0 && (task.doneWhen ?? []).every((d) => d.done === true))
    },
    {
      title: 'What comes next is clear',
      text: '"Make the page" doesn’t wait any more, so that is the next job. That is all planning is: small tasks, in the right order, each with a check. In the Details of the finished card, Moves shows each move with what caused it. With Change board you decide yourself where a run moves a card, and under Plan you put tasks in order.'
    }
  ]
})
