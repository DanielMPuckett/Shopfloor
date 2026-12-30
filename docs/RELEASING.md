# Releasing Shopfloor

This is the repeatable, documented process for cutting a Shopfloor release across
Windows, macOS, and Linux, per the policy in [MAINTENANCE.md](./MAINTENANCE.md#4-release-cadence).

## 1. Prepare the release

1. Decide the version number per semver (see MAINTENANCE.md §4).
2. Bump `"version"` in `package.json` on `main` and commit it.
3. For a public release, read [Anthropic's rules](https://code.claude.com/docs/en/legal-and-compliance)
   again and check that [ADR-019](./adr/ADR-019-claude-sign-in.md) still matches them.
4. Tag the commit and push the tag:

   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```

## 2. CI builds and publishes artifacts

Pushing a `v*` tag triggers [`.github/workflows/release.yml`](../.github/workflows/release.yml).
It runs three things at the same time, and publishes nothing until all of them pass:

- **The AI tools** ([`real-agents.yml`](../.github/workflows/real-agents.yml)): Claude, Codex, Grok
  Build and Ollama must each change a file.
- **The installers** ([`installers.yml`](../.github/workflows/installers.yml)): Windows, macOS and
  Linux each build theirs, and then test the app inside it. The app must open, take a project and a
  task, open the code editor without the internet, let Claude change a file, and read the text in a
  picture. Of the two macOS apps, only the one for Apple silicon is tested.
- **The unit tests**, on all three systems.

Pull requests that change the packaging run `installers.yml` too, and it can be started by hand on
the Actions page.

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
used. Ollama needs to run with a context length of 16k or more, and the model `qwen3:4b`. `REAL_OLLAMA_MODEL` chooses another one, for
example `ollama/llama3.1:8b`.

One more test runs the sample project in the app, with a real model that repairs a circuit. It takes up to 45 minutes without a graphics card:

```sh
pnpm build
REAL_OLLAMA_URL=http://127.0.0.1:11434 REAL_OLLAMA_MODEL=ministral-3:3b pnpm test:e2e three-tools -g 'a real model'
```

Then the files that were tested go to a GitHub Release for the tag. The tag has to be the version in
`package.json`, or it stops there. A version with a hyphen, such as `v0.2.0-beta.1`, becomes a
pre-release.

The release is a **draft**. It is not visible to users, and the auto-updater will not offer it, until
a maintainer publishes it in step 4.

## 3. Data survives the update

`installers.yml` checks this on Windows, macOS and Linux, and nothing is published when it fails. It
installs the newest release, adds a project, runs a task, installs the new version over it, and checks
that the project, the task, the run and `shopfloor.yaml` are all still there (`e2e/update.spec.ts`).
Until there is a release, the older version is the same code with a lower number, so this does not test
changes to the database yet. The unit tests of the migrations do.

It starts the installers itself. **Do the last part by hand**, on one computer that has the previous
version, after step 4: take the update that the app offers, and check that your projects are still
there. The automatic check can't do that, because the updater only sees published releases.

This works by construction, not by luck: the global database
(`app.getPath('userData')/shopfloor.db`, holding project registrations) and every
per-project database (`<projectPath>/.shopfloor/state.db`) both live outside the
app's installed resources directory, which is exactly what an update replaces. A
regression here would mean something started writing user data into the app
bundle itself — `src/main/__tests__/updater-persistence.test.ts` asserts the global
database path resolves under `userData`, not under the app's own install directory,
as an automated guard against that regression between manual release checks.

If data does not survive, don't publish the release, and take it back if it is already out. This is
a release blocker per MAINTENANCE.md §2's platform-support policy.

## 4. Publish the release

Read the draft, then publish it. The auto-updater will then start
offering it to installed clients.

## 5. Post-release

- Confirm the auto-updater picks up the new version from a previous install
  (Settings → About → Check for Updates).
- Announce the release per the usual channel.
