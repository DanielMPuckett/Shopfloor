# Code notebook

Mixes live code, charts and notes on one page.

- **Group:** Notebooks and reports, Used by every field
- **Who uses it:** Data analysts, engineers, students
- **Existing products:** Jupyter, Hex, Databricks notebooks
- **Status:** Selected, not built

## What it must do

- Mix Python, SQL, text and charts on one page.
- Update dependent cells automatically.
- Use data from any Shopfloor tool.
- Work without installing Python.
- Open and save Jupyter files.

**It is finished when** a sample Jupyter notebook runs from top to bottom with the same results.

## How it interacts with the system

- **Receives:** `dataset`, `text`, `project-files`
- **Produces:** `document`, `image`, `dataset`
- **Saves:** Notebooks are readable files in the project, with results saved separately.
- **Limits and approvals:** Code runs in the run space with the project's file and network limits.
- **Works with:** [Maths and modelling workspace](../notebooks-and-reports/maths-and-modelling-workspace.md), [Local data warehouse](../data-studio/local-data-warehouse.md), [Report builder](../notebooks-and-reports/report-builder.md)

## How it is used in a pipeline

A notebook runs with new data each night and its key numbers become checks for the next step.

**The step passes when** every cell runs in order without error.

```yaml
- type: custom
  name: code-notebook
  exec: shopfloor tool code-notebook run
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [JupyterLab: notebooks](https://jupyterlab.readthedocs.io/en/latest/user/notebook.html)
- [JupyterLab: the interface](https://jupyterlab.readthedocs.io/en/stable/user/interface.html)

## Building notes for the Notebooks and reports group

- **Possible building blocks:** Pyodide, marimo, Typst, KaTeX
- **Do not write from scratch:** Python and its scientific libraries
- **What Shopfloor adds:** Any tool's results open in a notebook and flow into a report.
