# Code review

Reviews changes line by line, with comments and approval.

- **Group:** Code workspace, Software engineering
- **Who uses it:** Developers
- **Existing products:** GitHub, GitLab, Bitbucket
- **Status:** Selected, not built

## What it must do

- Show changes side by side or inline, with moved code marked.
- Comment on lines and mark files as read.
- Show test, scan and rule results beside the code.
- Explain why each change was made, from the run's record.
- Approve, ask for changes or merge, locally or with GitHub.

**It is finished when** a pull request with 100 files can be reviewed, commented on and merged without opening a browser.

## How it interacts with the system

- **Receives:** `pr`, `test-run`, `finding`
- **Produces:** `pr`, `task`
- **Saves:** Local review comments are in the project database. GitHub reviews sync through the existing connection.
- **Limits and approvals:** Agents may comment and suggest. Approval and merge belong to a person unless the project's rules say otherwise.
- **Works with:** [Git client](../code-workspace/git-client.md), [Code quality checker](../code-workspace/code-quality-checker.md), [Visual comparison testing](../qa-workspace/visual-comparison-testing.md)

## How it is used in a pipeline

An agent reviews the change against the project's rules first. A person then sees only what still needs judgement.

**The step passes when** all required checks pass and no blocking comment is open.

```yaml
- type: custom
  name: code-review
  exec: shopfloor tool code-review status
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [GitHub: reviewing a pull request](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request)
- [GitLab: review a merge request](https://docs.gitlab.com/tutorials/reviews/)

## Building notes for the Code workspace group

- **Possible building blocks:** Monaco, language servers, tree-sitter, diff2html, mise
- **Do not write from scratch:** Language servers and compilers
- **What Shopfloor adds:** Every edit is checked against the project's rules as it is made.
