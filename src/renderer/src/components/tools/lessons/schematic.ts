import type { Problem } from '@shared/circuit/check'
import type { CircuitDesign } from '@shared/circuit/design'
import { circuitItem } from '@shared/circuit/nets'
import { defineLesson } from './lesson'

export interface SchematicLessonState {
  /** The schematic that is open. */
  design?: CircuitDesign
  /** What the wiring check says, while it is on. */
  problems?: readonly Problem[]
}

/** In the order that the current goes through them. The LED only lets it in at pin 2. */
const PARTS = ['battery', 'resistor', 'led'] as const

/** The label of each part, such as BT1. */
function labels(design: CircuitDesign | undefined): Array<string | undefined> {
  const parts = design != null ? circuitItem(design).parts : []
  return PARTS.map((id) => parts.find((p) => p.part?.id === id)?.ref)
}

/** How far the current gets: 1 is into the resistor, 2 into the LED, and 3 back into the battery. */
function reach(design: CircuitDesign | undefined): number {
  const [battery, resistor, led] = labels(design)
  if (design == null || battery == null || resistor == null || led == null) return 0
  const { nets } = circuitItem(design)
  const isJoined = (...pins: Array<[string, string]>): boolean => nets.some((net) => pins.every(([ref, pin]) => net.pins.some((p) => p.ref === ref && p.pin === pin)))
  // A wire past a part leaves it without current
  if (([[battery, '1', '2'], [resistor, '1', '2'], [led, '1', '2']] as const).some(([ref, a, b]) => isJoined([ref, a], [ref, b]))) return 0
  // A resistor works both ways round
  return Math.max(
    ...[['1', '2'], ['2', '1']].map(([into, out]) => {
      const ways = [isJoined([battery, '1'], [resistor, into]), isJoined([resistor, out], [led, '2']), isJoined([led, '1'], [battery, '2'])]
      const open = ways.indexOf(false)
      return open < 0 ? ways.length : open
    })
  )
}

const isHundredOhms = (design: CircuitDesign | undefined): boolean =>
  design != null && circuitItem(design).parts.some((p) => p.part?.id === 'resistor' && /^100\s*(\u03a9|\u2126|ohms?|r)?$/i.test((p.value ?? '').trim()))

export const schematicFirstCircuit = defineLesson<SchematicLessonState>({
  id: 'schematic-editor-first-circuit',
  tool: 'schematic-editor',
  title: 'Light an LED, and find a mistake',
  level: 'beginner',
  minutes: 12,
  steps: [
    {
      title: 'Current goes in a circle',
      text: 'A battery pushes electric current out at its + end. The current only flows when it can get back to the − end. On its way it can do something useful, such as light a lamp. A small lamp of this kind is called an LED. A schematic is the map of such a circle: each part has a symbol, and lines show the wires.'
    },
    {
      title: 'Start a schematic',
      text: 'Choose New schematic and give it a name, such as Lamp. If a schematic is already open, its name is at the top right, and New schematic is behind it.',
      hint: 'Waiting for an empty schematic',
      done: ({ design }) => design != null && Object.values(design.sheets).every((sheet) => sheet.parts.length === 0)
    },
    {
      title: 'Put three parts on it',
      text: 'In the list on the left, choose Battery, then click on the left of the drawing. Do the same with Resistor at the top, and with LED on the right. Leave some room between them.',
      hint: 'Waiting for a battery, a resistor and an LED',
      done: ({ design }) => labels(design).every((ref) => ref != null)
    },
    {
      title: 'Protect the LED',
      text: 'An LED takes more current than is good for it, and then it breaks. The resistor holds the current back. The battery gives 3 volts, and a green LED needs about 2. That leaves 1 volt for the resistor. 1 volt divided by 100 ohms is 0.01 ampere, which is right for a small LED. Click on the resistor. On the right, change its Value to 100.',
      hint: 'Waiting for a resistor of 100 ohms',
      done: ({ design }) => isHundredOhms(design)
    },
    {
      title: 'Draw two wires',
      text: 'Click on the upper end of the battery, the one with the +. Then click on one end of the resistor. That is a wire. Now draw one from the other end of the resistor to the LED. The LED has an arrow in it, and current only goes the way it points. So connect the wide end of the arrow.',
      hint: 'Waiting for both wires. Is the one at the LED at the wide end of its arrow?',
      done: ({ design }) => reach(design) >= 2
    },
    {
      title: 'Something is wrong',
      text: 'This lamp would stay dark. Do you see why? In a large circuit that is hard to see, so let Shopfloor look. Choose Check wiring at the top.',
      hint: 'Waiting for the check to find something. If you already drew a third wire, click on it and press Delete.',
      done: ({ problems }) => problems != null && problems.length > 0
    },
    {
      title: 'Repair it',
      text: 'The check puts a ring around each end that isn’t connected. The list called Wiring check says what is wrong with it. The current can’t get back to the battery! Draw the wire that is missing: from the LED to the lower end of the battery. The rings go away at once.',
      hint: 'Waiting for a closed circle and no mistakes',
      done: ({ design, problems }) => problems?.length === 0 && reach(design) >= 3
    },
    {
      title: 'You made a circuit',
      text: 'Current goes from the battery through the resistor and the LED, and back. With a real battery, resistor and LED, this lights up. The check finds ends that are open and outputs that work against each other. It can’t know what you want to build, so an LED that is the wrong way round is still yours to notice. Export, at the top, puts your schematic on paper. New part makes parts of your own.'
    }
  ]
})
