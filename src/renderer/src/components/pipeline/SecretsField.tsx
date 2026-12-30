import * as React from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Hint } from '@components/ui/Hint'
import { Input } from '@components/ui/Input'
import { useVault } from '@renderer/lib/use-vault'
import { isUsedBy, secretProblems, SECRET_FIELDS } from '@shared/vault'
import { FieldRow } from './FieldRow'

export interface SecretsFieldProps {
  type: string
  secrets: Record<string, string>
  onChange: (secrets: Record<string, string> | undefined) => void
}

/** Which secrets of the vault the command gets, and in which variables. Only names are kept in the project. */
export function SecretsField({ type, secrets, onChange }: SecretsFieldProps): React.JSX.Element {
  const { state, secrets: known } = useVault()
  // A row that isn't filled in yet, or has the variable of another, isn't in the step
  const [rows, setRows] = React.useState(() => Object.entries(secrets))
  const list = React.useId()

  // Changed elsewhere, such as in the source of the pipeline
  const key = JSON.stringify(secrets)
  const own = React.useRef(key)
  React.useEffect(() => {
    if (own.current === key) return
    own.current = key
    setRows(Object.entries(JSON.parse(key) as Record<string, string>))
  }, [key])

  function change(next: Array<[string, string]>): void {
    setRows(next)
    const filled = Object.fromEntries(next.filter(([variable]) => variable !== ''))
    own.current = JSON.stringify(filled)
    onChange(next.length > 0 ? filled : undefined)
  }

  function problemOf([variable, ref]: [string, string], i: number): string | undefined {
    if (rows.some(([other], j) => j < i && other === variable && variable !== '')) return 'Another secret has this variable'
    if (variable === '' || ref === '') return undefined
    const [problem] = secretProblems({ type, secrets: { [variable]: ref } } as { type: string })
    if (problem != null) return problem
    return state?.unlocked === true && !known.some((secret) => isUsedBy(secret, { ref })) ? 'The vault doesn’t have it' : undefined
  }

  return (
    <FieldRow label="Secrets" group>
      <datalist id={list}>
        {known.flatMap(({ name, kind }) => [name, ...(kind === 'login' || kind === 'certificate' ? SECRET_FIELDS[kind].filter(({ id }) => id !== 'notes').map(({ id }) => `${name}/${id}`) : [])]).map((ref) => <option key={ref} value={ref} />)}
      </datalist>
      {rows.length > 0 && (
        <ul aria-label="Secrets of this step" className="mb-2 flex flex-col gap-3">
          {rows.map(([variable, ref], i) => (
            <li key={i} className="flex items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Input aria-label="Variable" className="font-mono" placeholder="DEPLOY_KEY" spellCheck={false} value={variable} onChange={({ target }) => change(rows.map((row, j) => (j === i ? [target.value.trim(), row[1]] : row)))} />
                <Input aria-label="Name of the secret" className="font-mono" placeholder="deploy-key" spellCheck={false} list={list} value={ref} error={problemOf([variable, ref], i)} onChange={({ target }) => change(rows.map((row, j) => (j === i ? [row[0], target.value.trim()] : row)))} />
              </div>
              <Button size="icon" variant="ghost" aria-label={`Remove secret ${variable || i + 1}`} onClick={() => change(rows.filter((_, j) => j !== i))}><X size={14} /></Button>
            </li>
          ))}
        </ul>
      )}
      <span className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={() => setRows([...rows, ['', '']])}>
          <Plus size={12} className="mr-1" aria-hidden="true" />
          Add secret
        </Button>
        <Hint label="secrets">The command finds the secret in this variable. You are asked before it is used for the first time. Its value is kept out of the log and of what agents see.</Hint>
      </span>
    </FieldRow>
  )
}
