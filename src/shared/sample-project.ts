import { MAIN, designText, emptyDesign, type CircuitDesign, type PlacedPart } from './circuit/design'
import type { Point } from './circuit/symbol'
import { stationCapture } from './capture/example'
import { BUILT_IN_PARTS } from './library/parts'
import { withGraph } from './pipeline-graph'
import { NEW_RULE, saveRule } from './pipeline-rules'
import type { PipelineData } from './pipeline-types'

// ---------------------------------------------------------------------------
// A project that shows how tools work together. One task goes through the Work
// board, the Schematic editor and the Packet analyzer, and an agent repairs
// what the wiring check finds. All that is in it is made up.
// ---------------------------------------------------------------------------

export const SAMPLE_NAME = 'garden-station'
export const SAMPLE_CIRCUIT = 'circuits/station.circuit.yaml'
export const SAMPLE_CAPTURE = 'captures/station.pcapng'

/** The label that should be on both ends, and how one end has it. */
export const SAMPLE_LABEL = { right: 'LIGHT', wrong: 'LIGTH' }

export const SAMPLE_TASK = {
  title: 'Repair the light of the garden station',
  description: `The light of the station stays dark. Find the mistake in ${SAMPLE_CIRCUIT} and repair it.`,
  doneWhen: [{ text: 'The wiring check finds nothing' }, { text: 'No connection failed in the recorded traffic' }]
}

const PROMPT = `Repair the wiring in ${SAMPLE_CIRCUIT}.
First use your tool that checks the wiring. It says what is wrong and where.
A label connects all wires that have a label with exactly the same name. When two names look alike, one of them is usually a typing mistake.
Correct only the wrong word in the file, and leave everything else in it as it is.
Then write one sentence about what you changed to notes.md.`

/** The battery, a resistor and the light, with a typing mistake in one label. */
export function sampleCircuit(): CircuitDesign {
  const design = emptyDesign('Garden station')
  const place = (ref: string, part: string, at: Point, value: string): PlacedPart => {
    const entry = BUILT_IN_PARTS.find((p) => p.id === part)
    if (entry == null) throw new Error(`There is no part "${part}".`)
    design.library.part[part] = { name: entry.name, version: entry.version, value: entry.value }
    return { id: ref.toLowerCase(), part, ref, value, at }
  }
  const sheet = design.sheets[MAIN]
  sheet.parts = [place('BT1', 'battery', [50.8, 76.2], '3 V'), place('R1', 'resistor', [76.2, 67.31], '100 Ω'), place('D1', 'led', [63.5, 81.28], 'Green')]
  sheet.wires = [
    [[50.8, 71.12], [50.8, 63.5]],
    [[50.8, 81.28], [59.69, 81.28]],
    [[67.31, 81.28], [76.2, 81.28], [76.2, 71.12]]
  ]
  sheet.labels = [
    { reach: 'sheet', name: SAMPLE_LABEL.right, at: [50.8, 63.5] },
    { reach: 'sheet', name: SAMPLE_LABEL.wrong, at: [76.2, 63.5] }
  ]
  return design
}

export function samplePipeline(model: string): PipelineData {
  const pipeline = withGraph({
    steps: [
      { type: 'custom', name: 'is it ready', exec: 'shopfloor tool work-board-and-backlog check-ready' },
      { type: 'invoke-model', name: 'repair', model, tools: ['schematic-editor/check-wiring'], system_prompt: PROMPT },
      { type: 'custom', name: 'check the wiring', exec: `shopfloor tool schematic-editor check-wiring --file=${SAMPLE_CIRCUIT} --strict` },
      { type: 'custom', name: 'check the traffic', exec: `shopfloor tool packet-analyzer analyze --file=${SAMPLE_CAPTURE}` },
      { type: 'human-gate', name: 'look at it', prompt: 'Is the light repaired? Open what each step returned, and keep the changes if they are right.' }
    ]
  })
  const [, repair, wiring] = pipeline.nodes ?? []
  return saveRule(pipeline, wiring.id, { ...NEW_RULE, text: 'The wiring must have no problems', otherwise: 'go-back', targetNodeId: repair.id })
}

/** The files of the project beside shopfloor.yaml, by their path. */
export const sampleFiles = (): Record<string, string | Uint8Array> => ({
  [SAMPLE_CIRCUIT]: designText(sampleCircuit()),
  [SAMPLE_CAPTURE]: stationCapture()
})
