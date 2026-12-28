# Development environment manager

Installs and switches the tool versions each project needs.

- **Group:** Code workspace, Software engineering
- **Who uses it:** Developers
- **Existing products:** mise, Nix, Dev Containers
- **Status:** Selected, not built

## What it must do

- Read the tool versions a project asks for.
- Install them without changing the rest of the computer.
- Switch automatically between projects and worktrees.
- Check that a new computer has everything it needs.
- Support container-based setups when Docker or Podman is present.

**It is finished when** two projects with different Node and Python versions run side by side on a clean computer.

## How it interacts with the system

- **Receives:** `project-files`
- **Produces:** `project-files`, `log`
- **Saves:** Versions are listed in the project. Downloaded tools are shared between projects in a local folder.
- **Limits and approvals:** Installing a tool the project does not list needs approval.
- **Works with:** [Terminal](../terminal-and-remote-access/terminal.md), [Isolated run space](../safe-sandbox/isolated-run-space.md), [Build and deploy pipelines](../delivery-and-release/build-and-deploy-pipelines.md)

## How it is used in a pipeline

Each run's worktree gets the right tool versions before the first step, so results match on every computer.

**The step passes when** every required tool is present at the exact version.

```yaml
- type: custom
  name: development-environment-manager
  exec: shopfloor tool development-environment-manager ensure
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [mise](https://mise.jdx.dev/)
- [VS Code: developing inside a container](https://code.visualstudio.com/docs/devcontainers/containers)

## Building notes for the Code workspace group

- **Possible building blocks:** Monaco, language servers, tree-sitter, diff2html, mise
- **Do not write from scratch:** Language servers and compilers
- **What Shopfloor adds:** Every edit is checked against the project's rules as it is made.
