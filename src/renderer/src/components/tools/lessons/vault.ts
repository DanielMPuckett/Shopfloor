import { defineLesson } from './lesson'

const NAME = 'practice-key'
const VARIABLE = 'PRACTICE_KEY'

/** The vault's own screen knows the secrets, and Pipelines the rest. */
export interface VaultLessonState {
  secrets?: string[]
  steps?: Array<{ command: string; refs: string[] }>
  /** The run on the flowchart, once it has ended. */
  run?: { id: string; output: string }
}

const isUsed = ({ steps = [] }: VaultLessonState): boolean => steps.some(({ refs }) => refs.includes(NAME))

export const vaultFirstSecret = defineLesson<VaultLessonState>({
  id: 'password-and-secrets-vault-first-secret',
  tool: 'password-and-secrets-vault',
  title: 'Use a secret without showing it',
  level: 'beginner',
  minutes: 8,
  steps: [
    {
      title: 'Why a vault',
      text: 'Programs need secrets too: the password of a database, or a key that lets them put a website online. It is tempting to write one into a file of the project. But files get copied, shared and sent to AI models, and then the secret is out. A vault keeps it encrypted in one place, and your files only say its name. If you have no vault yet, make one now. Choose a password you will remember.'
    },
    {
      title: 'Keep a practice secret',
      text: `Choose New secret. Leave Kind at Key. As the Name, type ${NAME}. As the Key, make something up, such as "blue giraffe 42". Then choose Save.`,
      page: 'tool',
      hint: `Waiting for a secret named ${NAME}`,
      done: ({ secrets = [] }) => secrets.includes(NAME)
    },
    {
      title: 'Hidden until you ask',
      text: 'You see dots instead of the key, so nobody can read it over your shoulder. The eye shows it. The button beside the eye copies it without showing it, and it leaves the clipboard again after 30 seconds.',
      page: 'tool'
    },
    {
      title: 'Make a pipeline to practise in',
      text: 'A pipeline is a list of steps that Shopfloor does for you, one after the other. The button makes one named practice, beside your own, with a single step. That step runs a command that prints the key, which a real program should never do. Choose the step to see its settings.',
      page: 'pipelines',
      make: 'Make the practice pipeline',
      hint: 'Waiting for the pipeline',
      done: ({ steps = [] }) => steps.some(({ command }) => command.includes(VARIABLE))
    },
    {
      title: 'Give the step your secret',
      text: `The command looks for the key under the name ${VARIABLE}, but it isn’t there yet. Choose the step print-key. In its settings, below the command, choose Add secret. In the first field, type ${VARIABLE}. In the second, type ${NAME}. Your project now has the name of the secret, and not the secret.`,
      page: 'pipelines',
      hint: 'Waiting for the step to have the secret',
      done: isUsed
    },
    {
      title: 'Run it',
      text: 'Choose Run at the top, type "Practice" and choose Run again. The run stops to ask whether this step may use the secret. It does that the first time, and whenever the command changes, so nobody can slip in another one. Choose Allow.',
      page: 'pipelines',
      hint: 'Waiting for the run to end',
      done: (now, start) => now.run != null && now.run.id !== start.run?.id && now.run.output.includes(`[secret: ${NAME}]`)
    },
    {
      title: 'Look for the key',
      text: `Choose the step print-key again, and look at its Output. The command printed your key, but you read [secret: ${NAME}]. Shopfloor took the key out before it kept or showed anything. The same goes for what later steps and AI agents get to see.`,
      page: 'pipelines'
    },
    {
      title: 'Tidy up',
      text: 'Delete the pipeline named practice: point at its name at the top, and choose the cross beside it.',
      page: 'pipelines',
      hint: 'Waiting for the pipeline to be gone',
      done: (now) => now.steps != null && !isUsed(now)
    },
    {
      title: 'With your own secrets',
      text: `You can delete ${NAME} here too. When you add real secrets, give each its own hard password: New secret, Login, Make one. An AI agent never gets a secret, only steps with a command do. If a pipeline ever asks for a secret and you don’t know why, say no.`,
      page: 'tool'
    }
  ]
})
