import React, { useEffect, useRef } from 'react'
import type { Monaco } from '@monaco-editor/react'
import { MonacoEditor } from '../code/MonacoEditor'
import { BASE_EDITOR_OPTIONS, defineShopfloorTheme, monacoTheme } from '../code/monacoOptions'

interface YamlEditorProps {
  value: string
  theme: 'light' | 'dark'
  readOnly?: boolean
  onChange?: (value: string) => void
  onSave?: (value: string) => void
}

export function YamlEditor({ value, theme, readOnly, onChange, onSave }: YamlEditorProps): React.JSX.Element {
  // The editor keeps the shortcut it was given first, so that has to look up the current callback.
  const onSaveRef = useRef(onSave)
  useEffect(() => {
    onSaveRef.current = onSave
  }, [onSave])

  function handleMount(_editor: unknown, monaco: Monaco): void {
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
      <MonacoEditor
        height="100%"
        defaultLanguage="yaml"
        value={value}
        theme={monacoTheme(theme)}
        options={{
          ...BASE_EDITOR_OPTIONS,
          readOnly
        }}
        onChange={(v) => { if (v != null) onChange?.(v) }}
        beforeMount={defineShopfloorTheme}
        onMount={handleMount}
      />
    </div>
  )
}
