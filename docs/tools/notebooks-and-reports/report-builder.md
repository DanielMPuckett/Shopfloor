# Report builder

Turns results from any tool into a finished PDF.

- **Group:** Notebooks and reports, Used by every field
- **Who uses it:** Everyone
- **Existing products:** Microsoft Word, LaTeX, Typst
- **Status:** Selected, not built

## What it must do

- Combine text, charts, tables and pictures from any tool.
- Use templates with the user's own style.
- Fill in numbers directly from results.
- Number figures and references.
- Export PDF, Word and web pages.

**It is finished when** changing the source data and rebuilding updates every number and chart in the report.

## How it interacts with the system

- **Receives:** `document`, `dataset`, `image`, `finding`, `test-run`
- **Produces:** `document`
- **Saves:** Reports and templates are text files in the project.
- **Limits and approvals:** Text written by an agent is marked until a person accepts it.
- **Works with:** [Findings and report writer](../security-engagement-workspace/findings-and-report-writer.md), [Dashboard builder](../data-studio/dashboard-builder.md), [Page layout](../image-and-motion-editor/page-layout.md)

## How it is used in a pipeline

At the end of a run, the pipeline fills a template with the real results and gives the PDF to a person.

**The step passes when** no number is missing and every figure comes from a recorded result.

```yaml
- type: custom
  name: report-builder
  exec: shopfloor tool report-builder build
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Quarto: parameters](https://quarto.org/docs/computations/parameters.html)
- [Quarto: PDF basics](https://quarto.org/docs/output-formats/pdf-basics.html)

## Building notes for the Notebooks and reports group

- **Possible building blocks:** Pyodide, marimo, Typst, KaTeX
- **Do not write from scratch:** Python and its scientific libraries
- **What Shopfloor adds:** Any tool's results open in a notebook and flow into a report.
