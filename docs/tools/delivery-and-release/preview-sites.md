# Preview sites

Gives each change its own running copy to look at.

- **Group:** Delivery and release, DevOps
- **Who uses it:** Developers, designers, QA testers
- **Existing products:** Vercel, Netlify
- **Status:** Selected, not built

## What it must do

- Start a separate running copy for each change.
- Give it its own address and sample data.
- Show it at phone and desktop size.
- Collect comments on the page.
- Remove it when the change is closed.

**It is finished when** three changes can be opened side by side without sharing ports or data.

## How it interacts with the system

- **Receives:** `pr`, `app-build`
- **Produces:** `service`, `image`, `task`
- **Saves:** Copies run in the change's worktree. The optional server is needed only to share them with others.
- **Limits and approvals:** Previews are private to this computer unless the user shares them through their own server.
- **Server:** The desktop app does this tool's work while it is open. The optional self-hosted server is needed to share it or keep it running when the computer is off.
- **Works with:** [Code review](../code-workspace/code-review.md), [Visual comparison testing](../qa-workspace/visual-comparison-testing.md), [Optional self-hosted server](../shared-server/optional-self-hosted-server.md)

## How it is used in a pipeline

After the build, the preview starts, screenshots are taken, and the link appears in the review.

**The step passes when** the preview answers and its main page loads without errors.

```yaml
- type: custom
  name: preview-sites
  exec: shopfloor tool preview-sites start
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Netlify: deploy previews](https://docs.netlify.com/deploy/deploy-types/deploy-previews/)
- [Vercel: environments](https://vercel.com/docs/deployments/environments)

## Building notes for the Delivery and release group

- **Possible building blocks:** Existing pipelines, OpenFeature, Changesets, Verdaccio, GlitchTip
- **Do not write from scratch:** Container engines
- **What Shopfloor adds:** An error links back to the run, rule and change that caused it.
