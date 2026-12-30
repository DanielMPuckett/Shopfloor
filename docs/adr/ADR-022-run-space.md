# ADR-022: Isolated run spaces use sandbox-runtime

## Status

Accepted

## Context

Commands, unknown packages and agents need to run without reaching the rest of the computer, on
Windows, macOS and Linux, without Docker. Each system has its own way to enforce that, and a mistake
in it can't be seen from the outside.

## Decision

[sandbox-runtime](https://github.com/anthropic-experimental/sandbox-runtime) (Apache-2.0) builds the
walls. It is the part of Claude Code that does the same, it covers all three systems, and it uses what
the operating system already has: `bubblewrap` and seccomp on Linux, Seatbelt on macOS, a separate
account and firewall rules on Windows. Its version is pinned, because it is still a preview.
`src/main/run-space/run-space.ts` is the only file that uses it.

- **What isn't given is blocked.** A command sees the folders in the limits, the system's programs and
  an empty home of its own. It reaches only the listed addresses, through a proxy that checks each one.
  On Linux it has no network of its own that could go around the proxy.
- **The limits are in the project's pipeline file**, as `run_space`. They are read from the project and
  never from the copy a run works in, and no command can change that file, Shopfloor's data or its
  settings. So neither a command nor an agent can widen its own limits.
- **The environment is not passed on**, apart from a few variables such as `PATH` and `LANG`: it can hold
  keys.
- **Memory is measured four times a second** for the command and everything it started, and it is all
  stopped above the limit. A hard limit needs rights that a normal user doesn't have on every system.
- **Attempts are recorded from outside.** On Linux, `strace` reads each call for a file or an address from
  the system. The command can't reach it, and the walls don't depend on it. A blocked path counts when it
  exists on this computer, so that ordinary searching for files isn't reported. `/proc`, `/sys` and `/dev`
  are left out: programs look there each time they start. The record is written after the command has
  ended, to `.shopfloor/files` in the project, which no run space can change. The item has its hash.
- **One run space per process.** The library keeps one set of walls at a time. `shopfloor tool` starts a
  process for each run already.

- **Snapshots hold every file a command can change**, ignored files and packages too, so a reset leaves
  nothing behind. They are Shopfloor's own copies in `.shopfloor/snapshots`, not Git commits, which leave
  out ignored files. Each different file is kept once. `snapshots_mb` limits them all together; the
  oldest are deleted first. In the project itself, the history (`.git`) can't be changed from a run space
  and isn't in a snapshot, so going back never removes a commit.

```yaml
run_space:
  read: [~/datasets]
  write: [.]
  network: [registry.npmjs.org, '*.example.com:443']
  memory_mb: 2048
  minutes: 10
  snapshots_mb: 5000
```

Without `run_space`, a command can change the project (or the run's copy), has no network, 2 GB of
memory and 10 minutes.

### Pipeline steps

A step with `run_space: true` uses these limits.

- **A command or test step** runs its command in the run space. It gets the step's items as usual, and
  the run's ports, but no other variables. Its exit code decides, and what was blocked is shown.
- **An agent step** gets one tool for commands, `run_command`, which goes through the run space. The AI
  program stays outside, because it needs its sign-in and the address of its model, and no command should
  reach those. Its own commands, web search and helper agents are switched off, so all four AI tools work
  the same way, on Windows too. Claude's file tools then also read only the run's copy. Codex and Grok
  Build can't limit what their file tools read, only what they change.

The work of a run is saved to its branch and pushed only when every step went well. A failed run keeps
it on this computer.

A command could leave something behind for a program outside. In a run's copy it can't change `.git`,
`.claude`, `.codex`, `.grok` or `.mcp.json`, and the project's git hooks don't run when Shopfloor commits
the work of such a run. **A later step without `run_space` runs the changed project with no walls**, so
use it on those steps too. Tool servers attached to an agent step run outside as well.

### macOS

- The system's log says what it blocked. Shopfloor waits until its own mark shows up in the log before the
  command starts, and again after it has ended, so nothing in between is missed. An account that can't
  read the log can't use a run space, because there would be no record. When a program is blocked at the same
  thing many times in a row, macOS puts that in one line and can lose the line after it. It can also lose
  all lines of one program that ended quickly. We ran one program 50 times, and 8 times its lines
  were gone, also when it ended slowly. The system doesn't say that it lost something. So an attempt can be
  missing from the record. It was still blocked: in 20 other runs
  that checked this too, 4 had no record, and all 20 were blocked. The tests check
  the blocking in every run, and the record in one of up to five runs.
- For a connection without the proxy, the log only has the port. For a request that the proxy refused,
  nothing says which program made it.
- macOS doesn't end what a command started when the command ends. A guard outside the walls does that, also
  when Shopfloor itself is stopped. Programs that leave the group are followed by `ps`, four times a
  second, so one that starts and leaves within that time can go on, still behind the walls.
- A command can't open a port, not even for itself.

### Windows

- Commands run as an account of their own, `srt-sandbox`, which firewall rules keep off the network. Set up
  this computer adds both once, and Windows asks for permission. It doesn't open the person's own folder,
  as the library would.
- The account gets the right to see that the folders on the way to the project are there, but not what is
  in them. Many programs can't start in the project without that. `icacls` would go through every file
  below to give it, so a small PowerShell script changes the folders alone.
- Shopfloor's own folder in the person's home isn't locked in addition when no other account can open it.
  To lock it, the library went through the person's whole home twice for each command, up to 27 seconds on
  GitHub's computers, while other programs waited. Without that, a command starts within about 2 seconds.
- Setting up also logs in as the new account once. Windows makes its folder then, which keeps the computer
  busy for up to 20 seconds.
- A command can also read what every account on the computer can read. Windows says only which requests the
  proxy refused, not which files or direct connections. The tool names both gaps in each result.
- Input and variables can't be passed to another account, so they go through files in the run space's own
  folder, which is deleted afterwards.
- A project needs a `shopfloor.yaml`. A rule can't protect a file that isn't there, and a command could
  make one with its own limits.
- A command takes about 2 seconds longer to start. Programs that use the encryption of Windows itself, such as its
  `curl`, can't reach an HTTPS address from inside. Those with their own, such as Node.js, can.

## Consequences

- Linux needs `bubblewrap`, `socat`, `ripgrep` and `strace`. The tool names what is missing and how to install it.
  Ubuntu 24.04 and newer also stop programs from making a sandbox until the person allows it, and 25.04
  and newer have a second rule for `bubblewrap` alone. The tool names the command that a person needs.
- The system's own folders, such as `/etc`, can be read. They hold no passwords that a normal user can see.
- Watching costs time: a command that opens many files takes two to three times as long to start.
- A command can't use a debugger or `strace` itself.
- sandbox-runtime itself also refuses changes to files that other programs would later run or obey, such
  as `.vscode`, `.mcp.json` and `.bashrc` in the project.
- A program can use more than its memory for up to a quarter of a second.
- A program that ignores the proxy variables can't connect at all, not even to a listed address.
- `git` in a run's copy can't see the repository, which is outside that copy.
- When a folder for writing is inside one for reading, what the command adds beside it disappears
  afterwards.
- A wall made by the operating system isn't a separate computer. The Virtual machine manager is for
  programs that are known to be hostile.
