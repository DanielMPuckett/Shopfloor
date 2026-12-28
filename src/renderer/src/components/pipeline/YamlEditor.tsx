import React, { useEffect, useRef } from 'react'
import Editor, { type Monaco } from '@monaco-editor/react'
import { BASE_EDITOR_OPTIONS, defineShopfloorTheme, monacoTheme } from '../code/monacoOptions'

const SCHEMA_URI = 'shopfloor://shopfloor-yaml.schema.json'

interface MonacoYaml {
  yamlDefaults?: { setDiagnosticsOptions: (opts: unknown) => void }
}

function configureMonaco(monaco: Monaco, schemaJson: string): void {
  (monaco.languages as unknown as { yaml?: MonacoYaml }).yaml?.yamlDefaults?.setDiagnosticsOptions({
    enableSchemaRequest: true,
    hover: true,
    completion: true,
    validate: true,
    schemas: [
      {
        uri: SCHEMA_URI,
        fileMatch: ['shopfloor.yaml', '*.shopfloor.yaml'],
        schema: JSON.parse(schemaJson) as object
      }
    ]
  })
}

interface YamlEditorProps {
  value: string
  theme: 'light' | 'dark'
  readOnly?: boolean
  onChange?: (value: string) => void
  onSave?: (value: string) => void
}

export function YamlEditor({ value, theme, readOnly, onChange, onSave }: YamlEditorProps): React.JSX.Element {
  const monacoRef = useRef<Monaco | null>(null)
  const schemaRef = useRef<string>('')
  // The editor keeps the shortcut it was given first, so that has to look up the current callback.
  const onSaveRef = useRef(onSave)
  useEffect(() => {
    onSaveRef.current = onSave
  }, [onSave])

  useEffect(() => {
    // Load schema from bundled JSON
    fetch('/src/schemas/shopfloor-yaml.schema.json')
      .then((r) => r.text())
      .then((text) => {
        schemaRef.current = text
        if (monacoRef.current != null) configureMonaco(monacoRef.current, text)
      })
      .catch(() => undefined)
  }, [])

  function handleBeforeMount(monaco: Monaco): void {
    monacoRef.current = monaco
    defineShopfloorTheme(monaco)
    if (schemaRef.current) configureMonaco(monaco, schemaRef.current)
  }

  function handleMount(_editor: unknown, monaco: Monaco): void {
    monacoRef.current = monaco

    // Ctrl+S / Cmd+S → immediate save
    if (typeof _editor === 'object' && _editor != null) {
      const ed = _editor as { addCommand: (key: number, fn: () => void) => void; getValue: () => string }
      ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        onSaveRef.current?.(ed.getValue())
      })
    }
  }

  return (
    <div className="flex-1 overflow-hidden">
      <Editor
        height="100%"
        defaultLanguage="yaml"
        value={value}
        theme={monacoTheme(theme)}
        options={{
          ...BASE_EDITOR_OPTIONS,
          readOnly
        }}
        onChange={(v) => { if (v != null) onChange?.(v) }}
        beforeMount={handleBeforeMount}
        onMount={handleMount}
      />
    </div>
  )
}
