# Local AI model runner

Runs AI models on your own computer.

- **Group:** Code workspace, Software engineering
- **Who uses it:** Developers, privacy-minded users
- **Existing products:** Ollama, LM Studio
- **Status:** Selected, not built

## What it must do

- Download open models and show their size and license first.
- Say whether the computer can run a model well.
- Run models for chat, code and embeddings.
- Offer them to pipelines like any other AI provider.
- Show speed and memory use.

**It is finished when** a pipeline finishes with the network switched off, using only a local model.

## How it interacts with the system

- **Receives:** `text`, `image`
- **Produces:** `text`, `model`
- **Saves:** Models are in a shared local folder. The choice of model is saved per step.
- **Limits and approvals:** Downloads need approval because of their size. Models get the same tool limits as cloud providers.
- **Works with:** [Model training tracker](../data-studio/model-training-tracker.md), [Isolated run space](../safe-sandbox/isolated-run-space.md), [API client](../api-client-and-web-traffic-inspector/api-client.md)

## How it is used in a pipeline

A pipeline uses a local model for private files and a cloud provider for the rest, chosen step by step.

**The step passes when** the model answers in the required format within the time limit.

```yaml
- type: custom
  name: local-ai-model-runner
  exec: shopfloor tool local-ai-model-runner serve
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Ollama quickstart](https://docs.ollama.com/quickstart)
- [LM Studio: get started](https://lmstudio.ai/docs/app/basics)

## Building notes for the Code workspace group

- **Possible building blocks:** Monaco, language servers, tree-sitter, diff2html, mise
- **Do not write from scratch:** Language servers and compilers
- **What Shopfloor adds:** Every edit is checked against the project's rules as it is made.
