/// <reference types="vite/client" />
import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'

// The background workers come ready-made with the editor. Their file names hold a version, hence the pattern.
const files = import.meta.glob<string>('../../../../../node_modules/monaco-editor/min/vs/assets/*.worker-*.js', {
  query: '?url',
  import: 'default',
  eager: true
})

const WORKERS: Record<string, string> = {
  css: 'css',
  scss: 'css',
  less: 'css',
  html: 'html',
  json: 'json',
  typescript: 'ts',
  javascript: 'ts'
}

self.MonacoEnvironment = {
  getWorker: (_moduleId, label) => {
    const name = WORKERS[label] ?? 'editor'
    const path = Object.keys(files).find((file) => file.includes(`/${name}.worker-`))
    if (path == null) throw new Error(`The code editor has no ${name} worker`)
    return new Worker(files[path])
  }
}

// Without this, the package downloads the editor from a content delivery network.
loader.config({ monaco })
