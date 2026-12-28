# Model training tracker

Records machine learning runs, data and results.

- **Group:** Data studio, Data
- **Who uses it:** Data scientists
- **Existing products:** Weights & Biases, MLflow
- **Status:** Selected, not built

## What it must do

- Record settings, code version, data and results for each training run.
- Compare runs in charts.
- Store models with a name and stage.
- Repeat a past run.
- Accept the MLflow logging format.

**It is finished when** any stored model can be traced to its data and code, and trained again with close results.

## How it interacts with the system

- **Receives:** `dataset`, `model`, `metric`
- **Produces:** `model`, `metric`, `document`
- **Saves:** Records and models are in local storage chosen by the user.
- **Limits and approvals:** Runs have a time and cost limit. Test data is hidden from the training step.
- **Works with:** [Local AI model runner](../code-workspace/local-ai-model-runner.md), [Code notebook](../notebooks-and-reports/code-notebook.md), [Data quality checks](../data-studio/data-quality-checks.md)

## How it is used in a pipeline

An agent tries several settings, the best model is tested on data it has not seen, and a person approves its use.

**The step passes when** the new model beats the current one on the test data by the chosen amount.

```yaml
- type: custom
  name: model-training-tracker
  exec: shopfloor tool model-training-tracker compare
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [MLflow: tracking](https://mlflow.org/docs/latest/ml/tracking/)
- [Weights & Biases: experiments](https://docs.wandb.ai/models/track)

## Building notes for the Data studio group

- **Possible building blocks:** DuckDB, dbt Core, Perspective, Observable Plot, Great Expectations
- **Do not write from scratch:** Query engine (DuckDB)
- **What Shopfloor adds:** Data checks act as pipeline gates, and data jobs use the same visual builder.
