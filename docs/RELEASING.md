# Releasing Shopfloor

This is the repeatable, documented process for cutting a Shopfloor release across
Windows, macOS, and Linux, per the policy in [MAINTENANCE.md](./MAINTENANCE.md#4-release-cadence).

## 1. Prepare the release

1. Decide the version number per semver (see MAINTENANCE.md §4).
2. Bump `"version"` in `package.json` on `main` and commit it.
3. Tag the commit and push the tag:

   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```

## 2. CI builds and publishes artifacts

Pushing a `v*` tag triggers [`.github/workflows/release.yml`](../.github/workflows/release.yml).
It first gives each AI tool one real task ([`real-agents.yml`](../.github/workflows/real-agents.yml)):
Claude, Codex, Grok Build and Ollama must each change a file, and Claude must start in the installed
app. Nothing is built until all of them pass.

**No test uses an account or a key**, so a release needs none. The programs are the real ones, but the
models of Claude, Codex and Grok Build are stand-ins. Ollama's model is real, because it runs on the
test machine itself. So these tests notice when a new version of a program stops working with
Shopfloor. They can't notice a change on a provider's side, such as a model that is no longer offered.

To run the same tests on your own computer:

```sh
pnpm test:real                          # every tool that is set up; the others show as skipped
REAL_TOOLS=ollama,codex pnpm test:real  # only these, and they must be set up
```

Codex and Grok Build need to be installed, but not signed in: your own settings and sign-ins are not
used. Ollama needs to run, with the model `qwen3:4b`. `REAL_OLLAMA_MODEL` chooses another one, for
example `ollama/llama3.1:8b`.

Then it runs on Windows, macOS, and Linux runners in parallel. Each runner:

1. Installs dependencies and runs the unit test suite (`pnpm test`) — a failure here
   blocks that platform's artifacts from publishing.
2. Builds and uploads its platform's installers to the GitHub Release matching the
   pushed tag, via `electron-builder --publish always` (see the `release:win` /
   `release:mac` / `release:linux` scripts in `package.json`).

electron-builder creates the GitHub Release as a **draft** the first time artifacts
are uploaded for a tag. It stays a draft — not visible to users, and the
auto-updater will not offer it — until a maintainer publishes it in step 4.

## 3. Required: verify data persists across the update

**This step is mandatory for every release, not a one-time manual check.** The
auto-updater (`src/main/updater.ts`) replaces the application binary/resources but
must never touch the user's data. Perform this before publishing the draft release:

1. Install the **previous** released version (the one users are currently running).
2. Register a project, create a task, and run it so a run/wave/grade history exists.
3. Note the project's registration and the task's title for comparison.
4. Install the **new** version over it (same install location — do not uninstall
   first; this reproduces what the auto-updater does).
5. Launch the new version and confirm:
   - The project registered in step 2 is still listed.
   - The task and its run history from step 2 are still present.
   - `shopfloor.yaml` in the project's own directory is unchanged.

This works by construction, not by luck: the global database
(`app.getPath('userData')/shopfloor.db`, holding project registrations) and every
per-project database (`<projectPath>/.shopfloor/state.db`) both live outside the
app's installed resources directory, which is exactly what an update replaces. A
regression here would mean something started writing user data into the app
bundle itself — `src/main/__tests__/updater-persistence.test.ts` asserts the global
database path resolves under `userData`, not under the app's own install directory,
as an automated guard against that regression between manual release checks.

If data does not survive, **do not publish the draft release** — this is a release
blocker per MAINTENANCE.md §2's platform-support policy.

## 4. Publish the release

Once the persistence check passes on at least one platform (repeat on others when
feasible), publish the draft GitHub Release. The auto-updater will then start
offering it to installed clients.

## 5. Post-release

- Confirm the auto-updater picks up the new version from a previous install
  (Settings → About → Check for Updates).
- Announce the release per the usual channel.
