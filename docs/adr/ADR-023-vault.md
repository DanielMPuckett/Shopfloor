# ADR-023: How the vault keeps secrets

## Status

Accepted

## Context

People need logins, keys and certificates in their pipelines. A project file, a log or a message to a
model is no place for them. The vault keeps them on this computer, for all projects of one person.

## Decision

- **libsodium does the encryption.** Everything in the vault, names too, is one text encrypted with
  XChaCha20-Poly1305 and a random key of the vault. It uses the package `libsodium-wrappers-sumo` (ISC),
  the only build with Argon2id. Nothing here invents its own way to encrypt.
- **The vault's key is kept locked in two ways.** Always with the person's password, through Argon2id
  with 128 MB and three passes, which takes about half a second. And, if the person wants it, by the
  system: the Keychain on macOS, the data protection of Windows, or the keyring on Linux. A Mac with
  Touch ID asks for a fingerprint then. On Linux without a keyring this isn't offered, because Electron
  would use a password that everybody knows.
- **The password can't be brought back.** Nobody has it but the person. Without it and without the
  system's key, the vault stays closed.
- **It locks by itself** after 15 minutes without use, or another time the person chose, and when the
  computer sleeps or its screen locks. Only the key is in memory while it is open. Locking overwrites it.
- **The file is `~/.shopfloor/vault.json`**, which no run space can reach. A new one is written beside it
  and then put in its place. A second copy holds the same, for when a disk loses the first. Both are
  replaced together, so an old password or a deleted secret isn't left in one of them.
- **A damaged file is told from a wrong password** by a checksum. Shopfloor never writes over a file it
  can't read. Going back to the second copy keeps the damaged file.
- **Only the app opens the vault.** The `shopfloor` command and the steps of a pipeline get what the app
  hands them.

- **A value is hidden until the person asks for it.** Copying one doesn't show it. After 30 seconds, and
  when the app closes, it is taken off the clipboard, unless something else was copied since. A clipboard
  history of the system can still have it.

- **Weak, reused and old passwords are found on this computer.** zxcvbn-ts (MIT) knows the common ones and
  guesses the rest. Its optional check of leaked passwords on the internet isn't used. Old means more than a
  year. Security advice no longer asks for regular changes, so each warning can be dismissed, and it stays
  away until the value changes.

- **An import shows what it found before it adds anything.** It reads the exports of 1Password, Bitwarden,
  KeePass, KeePassXC and the browsers. What has no field here, such as one-time codes, goes into the notes. Values
  stay out of the page, and are forgotten when the preview closes or the vault locks. An export that
  Bitwarden encrypted and a KeePass database can't be read. The message says what to export instead.
- **An export asks for the vault's password,** also while the vault is open. The first choice is an encrypted
  file with a password of its own, which only Shopfloor reads. The readable ones carry a warning.

## Secrets in a pipeline

- **A step names what it needs.** `secrets: { DEPLOY_KEY: deploy-key }` gives the command of that step, and
  of no other, the secret in a variable. `database/username` names one part of a secret.
- **An agent never gets one.** It could print it in ways that no search finds.
- **A person allows it first.** The app asks when a pipeline first uses a secret, and again when the command
  of the step changes. What was allowed is kept inside the vault, so a project can't allow itself.
- **The run waits while the vault is locked,** and goes on by itself once it is open.
- **Values are taken out of everything the command gives back,** before it is shown, kept or passed on. That
  includes base64, hexadecimal and the way they are written in addresses and JSON. A command that writes a
  value to a file or commits it fails, and the value is overwritten.
- **A command that means harm can still get a secret out,** for example written backwards or sent to a server.
  That is why a person allows each command. The Isolated run space limits where it can send anything. On
  Windows a step can't have both, because variables go through a file there.

## What was looked at for security

| Someone who…                           | gets                                                                                      |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| copies the file                        | Nothing but its size, in steps of 4 KB. Guessing takes 128 MB and half a second each time |
| changes the file                       | An error. Changed or swapped parts don't open, and their use is checked too               |
| puts an older file back                | The older vault, still encrypted. Shopfloor can't tell                                    |
| uses the unattended, unlocked computer | What the person can see, until it locks. Not another password: that asks for the old one  |
| runs programs as this person           | With time, everything: such a program can wait until the vault is open. Use a run space   |

JavaScript can't overwrite text, so a value that was shown or used can stay in memory for a while.

## Consequences

- The app holds the key, not the pages it shows. A page gets a value only when the person asks for it.
- A later version can ask for more work from the password: the file says how much was used.
- The vault needs a backup of its own. An encrypted export makes one.
