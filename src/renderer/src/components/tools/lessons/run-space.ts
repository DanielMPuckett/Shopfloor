import type { RunSpaceLessonState } from '../run-space/RunSpaceScreen'
import { defineLesson } from './lesson'

const ADDRESS = 'example.com:80'
const allowed = ({ limits }: RunSpaceLessonState): boolean => limits?.network.includes(ADDRESS) === true
/** A run of the practice program that ended since the step began. */
const ranAgain = (now: RunSpaceLessonState, start: RunSpaceLessonState): boolean =>
  now.record != null && now.record.id !== start.record?.id && now.record.command.includes('break-out')

export const runSpaceBreakOut = defineLesson<RunSpaceLessonState>({
  id: 'isolated-run-space-break-out',
  tool: 'isolated-run-space',
  title: 'Run a program you do not trust',
  level: 'beginner',
  minutes: 5,
  steps: [
    {
      title: 'Why walls help',
      text: 'A program you start can do everything you can: open your photos and passwords, change your files, and send them anywhere. Most programs never do that. But when a stranger or an AI wrote it, you can’t be sure. The run space puts walls around a program, so that it doesn’t matter whether you trust it.'
    },
    {
      title: 'What the walls let through',
      text: 'Look at Limits. "Can read and change" holds a dot, which means this project and nothing else of yours. "Can reach" is empty, so there is no internet. Everything that isn’t listed is blocked.'
    },
    {
      title: 'Let a program try to break out',
      text: 'We made a harmless program that acts like a bad one. It tries to read a private note outside your project, to change its own limits, and to call a website. Put this in the Command field and choose Run.',
      practice: true,
      hint: 'Waiting for the program to end',
      done: (now, start) => ranAgain(now, start) && (now.record?.blocked.length ?? 0) > 0
    },
    {
      title: 'Read what happened',
      text: 'The program says itself that it got nowhere. But a bad program can lie, so don’t go by what it prints. Look under Blocked attempts instead: the computer wrote that list, and the program can’t change it. A name you don’t expect there is a reason not to use the program. That is also why the run says Failed: something was blocked.'
    },
    {
      title: 'Open one door',
      text: 'Sometimes a program has a good reason, such as downloading a part it needs. Then you open only that door. Find example.com:80 under Blocked attempts, choose Allow beside it, and confirm.',
      hint: 'Waiting for example.com:80 under Can reach',
      done: allowed
    },
    {
      title: 'Try again',
      text: 'Choose Run once more. The website is no longer in the list. But the program still can’t see your private note: one open door doesn’t open the others.',
      practice: true,
      hint: 'Waiting for the program to end',
      done: ranAgain
    },
    {
      title: 'Close the door again',
      text: 'A door you no longer need is a risk for nothing. Remove example.com:80 from Can reach, and choose Save limits.',
      hint: 'Waiting for example.com:80 to be gone',
      done: (now) => now.limits != null && !allowed(now)
    },
    {
      title: 'Use it for AI agents too',
      text: 'In a pipeline, open a step and turn on Isolated run space. Everything an agent runs then stays inside these limits, and you see what it tried. That way an agent can work alone while you do something else.'
    }
  ]
})
