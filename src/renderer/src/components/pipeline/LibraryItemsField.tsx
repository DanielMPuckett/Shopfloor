import * as React from 'react'
import { Link } from 'react-router-dom'
import type { StepLibraryItem } from '@shared/pipeline-types'
import { errorReason } from '@renderer/lib/error-reason'
import { Select } from '../ui/Select'
import { FieldRow } from './FieldRow'

type Kind = StepLibraryItem['kind']

interface Choice {
  kind: Kind
  name: string
  /** Set when the project has no copy yet. It gets one when the item is chosen. */
  copyFrom?: string
}

const KINDS: Kind[] = ['persona', 'prompt', 'skill']
const NONE = 'none'

/** What the project can use: its own copies, then library items it has no copy of. */
async function loadChoices(projectPath: string): Promise<Choice[]> {
  const perKind = await Promise.all(
    KINDS.map(async (kind) => {
      const [copies, items] = await Promise.all([
        window.shopfloor.library.listLocalCopies(projectPath, kind),
        window.shopfloor.library.listItems(kind)
      ])
      const names = new Set(copies.map((c) => c.name))
      return [
        ...[...names].map((name): Choice => ({ kind, name })),
        ...items.filter((i) => !names.has(i.name)).map((i): Choice => ({ kind, name: i.name, copyFrom: i.id }))
      ]
    })
  )
  return perKind.flat()
}

interface LibraryItemsFieldProps {
  projectPath: string
  items: StepLibraryItem[]
  onChange: (items: StepLibraryItem[]) => void
}

/** The persona, prompt and skills an agent gets from the library. */
export function LibraryItemsField({ projectPath, items, onChange }: LibraryItemsFieldProps): React.JSX.Element {
  const [choices, setChoices] = React.useState<Choice[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let current = true
    loadChoices(projectPath)
      .then((found) => { if (current) setChoices(found) })
      .catch((err: unknown) => { if (current) setError(errorReason(err, 'Could not read the library.')) })
    return () => {
      current = false
    }
  }, [projectPath])

  // Copying takes a moment, and the step may have changed by then.
  const latest = React.useRef(items)
  latest.current = items

  async function use(choice: Choice, only: boolean): Promise<void> {
    setError(null)
    try {
      if (choice.copyFrom != null) {
        await window.shopfloor.library.copyItemIntoProject(projectPath, choice.copyFrom)
        setChoices((prev) => prev?.map((c) => (c === choice ? { kind: c.kind, name: c.name } : c)) ?? null)
      }
      const rest = latest.current.filter((i) => i.kind !== choice.kind || (!only && i.name !== choice.name))
      onChange([...rest, { kind: choice.kind, name: choice.name }])
    } catch (err) {
      setError(errorReason(err, `Could not add ${choice.name}.`))
    }
  }

  const drop = (kind: Kind, name?: string): void =>
    onChange(items.filter((i) => i.kind !== kind || (name != null && i.name !== name)))

  const of = (kind: Kind): Choice[] => choices?.filter((c) => c.kind === kind) ?? []
  const isMissing = ({ kind, name }: StepLibraryItem): boolean =>
    choices != null && !of(kind).some((c) => c.name === name)
  const chosenSkills = items.filter((i) => i.kind === 'skill')
  const skillNames = [...of('skill').map((c) => c.name), ...chosenSkills.filter(isMissing).map((i) => i.name)]

  const single = (kind: 'persona' | 'prompt', label: string): React.JSX.Element => {
    const chosen = items.find((i) => i.kind === kind)
    const missing = chosen != null && isMissing(chosen)
    const options = [{ value: NONE, label: 'None' }, ...of(kind).map((c) => ({ value: c.name, label: c.name }))]
    if (chosen != null && !options.some((o) => o.value === chosen.name)) {
      options.push({ value: chosen.name, label: chosen.name })
    }
    return (
      <FieldRow label={label} group>
        <Select
          ariaLabel={label}
          value={chosen?.name ?? NONE}
          options={options}
          onValueChange={(name) => {
            const choice = of(kind).find((c) => c.name === name)
            if (name === NONE) drop(kind)
            else if (choice != null) void use(choice, true)
          }}
        />
        {missing && <p className="mt-1 text-xs text-warning">{chosen.name} is not in this project</p>}
      </FieldRow>
    )
  }

  return (
    <>
      {single('persona', 'Persona')}
      {single('prompt', 'Prompt')}
      <FieldRow label="Skills" group>
        {skillNames.length > 0 && (
          <ul className="flex flex-col gap-1">
            {skillNames.map((name) => {
              const missing = isMissing({ kind: 'skill', name })
              return (
                <li key={name}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={chosenSkills.some((i) => i.name === name)}
                      onChange={(e) => {
                        const choice = of('skill').find((c) => c.name === name)
                        if (!e.target.checked) drop('skill', name)
                        else if (choice != null) void use(choice, false)
                      }}
                    />
                    {name}
                    {missing && <span className="text-xs text-warning">not in this project</span>}
                  </label>
                </li>
              )
            })}
          </ul>
        )}
        {choices != null && skillNames.length === 0 && (
          <p className="text-sm text-text-muted">
            None yet. <Link to="/library" className="text-text underline">Open the Library</Link>
          </p>
        )}
      </FieldRow>
      {error != null && <p role="alert" className="mb-4 text-xs text-error">{error}</p>}
    </>
  )
}
