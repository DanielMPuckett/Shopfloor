import { serveAgentTools } from './tools/agent-tool-server'
import { runToolCommand } from './tools/command'

// The `shopfloor` command. The app starts it as a plain program, without a
// window (see tools/shopfloor-command.ts), so nothing here may load Electron.

async function main([command, ...rest]: string[]): Promise<number> {
  if (command === 'tool') {
    return runToolCommand(rest, {
      env: process.env,
      cwd: process.cwd(),
      print: (line) => process.stdout.write(`${line}\n`),
      printError: (line) => process.stderr.write(`${line}\n`),
      write: (text, to) => process[to].write(text)
    })
  }
  if (command === 'agent-tools' && rest.length === 1) {
    await serveAgentTools(rest[0])
    return 0
  }
  process.stderr.write('Usage: shopfloor tool <name> <action>\n"shopfloor tool list" shows every tool.\n')
  return command == null || command === '--help' ? 0 : 2
}

// Not process.exit(), which can cut off what is still being printed
void main(process.argv.slice(2)).then((code) => (process.exitCode = code))
