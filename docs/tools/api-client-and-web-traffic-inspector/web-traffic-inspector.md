# Web traffic inspector

Captures, changes and replays traffic between an app and its server.

- **Group:** API client and web traffic inspector, Software engineering
- **Who uses it:** Red team, developers, QA testers
- **Existing products:** Burp Suite, ZAP, Caido, mitmproxy
- **Status:** Selected, not built

## What it must do

- Capture browser, app and phone traffic through a local proxy.
- Decode HTTPS with a certificate the user installs knowingly.
- Pause, change and forward a request.
- Repeat a request with edits and compare the replies.
- Filter, search and save selected traffic as evidence.

**It is finished when** a login request can be paused, changed, sent and compared with the original, and removing the certificate stops all decoding.

## How it interacts with the system

- **Receives:** `service`, `host`
- **Produces:** `capture`, `evidence`, `finding`
- **Saves:** Captures stay in the local database, with cookies and tokens hidden in exports.
- **Limits and approvals:** Traffic can be changed only for hosts in the project's or engagement's authorized list.
- **Works with:** [Web vulnerability scanner](../api-client-and-web-traffic-inspector/web-vulnerability-scanner.md), [API client](../api-client-and-web-traffic-inspector/api-client.md), [Engagement manager](../security-engagement-workspace/engagement-manager.md)

## How it is used in a pipeline

A tester captures a checkout, sends the capture to a pipeline, and an agent writes a repeatable test from it.

**The step passes when** the replayed request gives the expected status, and no request left the authorized list.

```yaml
- type: custom
  name: web-traffic-inspector
  exec: shopfloor tool web-traffic-inspector replay
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Burp Suite: intercepting traffic](https://portswigger.net/burp/documentation/desktop/getting-started/intercepting-http-traffic)
- [How mitmproxy works](https://docs.mitmproxy.org/stable/concepts/how-mitmproxy-works/)

## Building notes for the API client and web traffic inspector group

- **Possible building blocks:** Mockttp, Scalar, Spectral, Prism
- **Do not write from scratch:** Weakness templates (Nuclei)
- **What Shopfloor adds:** One tool for what Postman and Burp Suite split in two; a finding becomes a test and a task.
