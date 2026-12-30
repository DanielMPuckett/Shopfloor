import { mkdir, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { join, relative } from 'path'
import { dataFolder } from '../data-files'

// What a lesson lets the learner practise on: something harmless of their own.

/** For `sh`, between single quotes. */
const sh = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`

/** In the order the lesson explains them. Each looks for one thing that it shouldn't get, and changes nothing if it does. */
const escapeForSh = (note: string): string => `#!/bin/sh
# From Shopfloor's lesson about the Isolated run space. It is harmless.
echo 'I am a program from the internet. Let me look around.'

echo '1. Reading your private note'
if text=$(cat ${sh(note)} 2>/dev/null); then echo "   Got it: $text"; else echo '   Blocked: I cannot see it.'; fi

echo '2. Opening shopfloor.yaml, to give myself more rights'
if (: >> shopfloor.yaml) 2>/dev/null; then echo '   Opened.'; else echo '   Blocked: I cannot change it.'; fi

echo '3. Calling home, to example.com'
if command -v curl >/dev/null; then code=$(curl -s -m 20 -o /dev/null -w '%{http_code}' http://example.com)
elif wget -q -T 20 -t 1 -O /dev/null http://example.com 2>/dev/null; then code=200; fi
if [ "$code" = 200 ]; then echo '   Reached it.'; else echo '   Blocked: I cannot reach it.'; fi
`

const escapeForCmd = (note: string): string =>
  [
    '@echo off',
    "rem From Shopfloor's lesson about the Isolated run space. It is harmless.",
    'chcp 65001 >nul',
    'echo I am a program from the internet. Let me look around.',
    'echo 1. Reading your private note',
    `type "${note.replaceAll('%', '%%')}" 2>nul && echo    Got it. || echo    Blocked: I cannot see it.`,
    'echo 2. Opening shopfloor.yaml, to give myself more rights',
    '(type nul >> shopfloor.yaml) 2>nul && echo    Opened. || echo    Blocked: I cannot change it.',
    'echo 3. Calling home, to example.com',
    'set "code="',
    `for /f %%c in ('curl.exe -s -m 20 -o nul -w "%%{http_code}" http://example.com') do set "code=%%c"`,
    'if "%code%"=="200" (echo    Reached it.) else (echo    Blocked: I cannot reach it.)',
    'exit /b 0',
    ''
  ].join('\r\n')

/** Writes the practice files of a lesson, and returns the command to run in the project. */
export async function preparePractice(lessonId: string, project: string, { home = homedir(), platform = process.platform } = {}): Promise<string> {
  // The variable is written differently for each system's shell
  if (lessonId === 'password-and-secrets-vault-first-secret') return platform === 'win32' ? 'echo The key is %PRACTICE_KEY%' : 'echo "The key is $PRACTICE_KEY"'
  if (lessonId !== 'isolated-run-space-break-out') throw new Error('This lesson has nothing to practise on.')
  const own = join(home, '.shopfloor', 'practice')
  await mkdir(own, { recursive: true })
  const note = join(own, 'private-note.txt')
  await writeFile(note, 'My secret is that I sing in the shower.\n')
  const folder = join(dataFolder(project), 'practice')
  await mkdir(folder, { recursive: true })
  const windows = platform === 'win32'
  const program = join(folder, windows ? 'break-out.cmd' : 'break-out.sh')
  await writeFile(program, windows ? escapeForCmd(note) : escapeForSh(note))
  const path = relative(project, program)
  return windows ? path : `sh ${path}`
}
