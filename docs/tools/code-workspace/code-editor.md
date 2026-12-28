# Code editor

Edits code with completion, navigation and error checks.

- **Group:** Code workspace, Software engineering
- **Who uses it:** Developers, students
- **Existing products:** VS Code, IntelliJ IDEA, Zed, Neovim
- **Status:** Selected, not built

## What it must do

- Edit large files with highlighting, many cursors and folding.
- Offer completion, go to definition, rename and live errors through language servers.
- Search and replace across the project.
- Show who changed a line and which run did it.
- Mark lines that break a project rule while typing.

**It is finished when** rename works across a real project, and a file of 50,000 lines stays quick to edit.

## How it interacts with the system

- **Receives:** `project-files`
- **Produces:** `project-files`, `pr`
- **Saves:** Files stay in the project folder or a run's worktree. Open tabs are remembered locally.
- **Limits and approvals:** Agents edit in their own worktree, so a person's open files are never changed underneath them.
- **Works with:** [Code review](../code-workspace/code-review.md), [Git client](../code-workspace/git-client.md), [Code quality checker](../code-workspace/code-quality-checker.md)

## How it is used in a pipeline

A run pauses at a human step, opens the exact file, and continues with the person's edit as its new starting point.

**The step passes when** no errors from the language server in the changed files.

```yaml
- type: custom
  name: code-editor
  exec: shopfloor tool code-editor check-files
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [VS Code: IntelliSense](https://code.visualstudio.com/docs/editing/intellisense)
- [Language Server Protocol](https://microsoft.github.io/language-server-protocol/)

## Building notes for the Code workspace group

- **Possible building blocks:** Monaco, language servers, tree-sitter, diff2html, mise
- **Do not write from scratch:** Language servers and compilers
- **What Shopfloor adds:** Every edit is checked against the project's rules as it is made.
