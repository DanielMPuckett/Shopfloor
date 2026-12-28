# Git client

Shows history and branches, and helps commit, merge and resolve conflicts.

- **Group:** Code workspace, Software engineering
- **Who uses it:** Developers
- **Existing products:** GitKraken, Sourcetree, lazygit, Fork
- **Status:** Selected, not built

## What it must do

- Show branches and history as a graph.
- Stage single lines, commit, amend and stash.
- Merge and rebase with a three-way conflict view.
- Find the commit that caused a problem.
- Undo the last action safely.

**It is finished when** a conflicted merge can be resolved and then undone, leaving the repository exactly as before.

## How it interacts with the system

- **Receives:** `project-files`
- **Produces:** `pr`, `project-files`
- **Saves:** Everything is in the normal Git repository. Shopfloor adds only which run made each commit.
- **Limits and approvals:** Agents never force-push or rewrite shared history without a person.
- **Works with:** [Code review](../code-workspace/code-review.md), [Code editor](../code-workspace/code-editor.md), [Release notes and versions](../delivery-and-release/release-notes-and-versions.md)

## How it is used in a pipeline

When two agents' branches conflict, a pipeline prepares the merge, runs the tests and asks a person about the lines it could not settle.

**The step passes when** the merge has no conflict markers left and the tests pass.

```yaml
- type: custom
  name: git-client
  exec: shopfloor tool git-client check-merge
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [GitKraken: branching and merging](https://help.gitkraken.com/gitkraken-desktop/branching-and-merging/)
- [Pro Git: branching and merging](https://git-scm.com/book/en/v2/Git-Branching-Basic-Branching-and-Merging)

## Building notes for the Code workspace group

- **Possible building blocks:** Monaco, language servers, tree-sitter, diff2html, mise
- **Do not write from scratch:** Language servers and compilers
- **What Shopfloor adds:** Every edit is checked against the project's rules as it is made.
