# Accessibility checker

Checks contrast, labels, keyboard use and reading order.

- **Group:** Design studio, Design
- **Who uses it:** Designers, QA testers, developers
- **Existing products:** Stark, axe DevTools, WAVE
- **Status:** Selected, not built

## What it must do

- Check contrast, labels, headings and roles against WCAG 2.2.
- Walk through a page by keyboard and show the order.
- Show what a screen reader would announce.
- Check designs as well as running apps.
- Separate what was checked by machine from what a person must check.

**It is finished when** a page with planted faults has each one found, and the report lists the manual checks still to do.

## How it interacts with the system

- **Receives:** `design`, `service`, `app-build`
- **Produces:** `finding`, `document`
- **Saves:** Results are kept for each page and version, with the manual checks a person completed.
- **Limits and approvals:** The report never claims full accessibility from automatic checks alone.
- **Works with:** [Interface designer](../design-studio/interface-designer.md), [Test runner](../test-lab/test-runner.md), [Design system manager](../design-studio/design-system-manager.md)

## How it is used in a pipeline

The check runs on every changed screen, an agent fixes the failures, and a person completes the short manual list before release.

**The step passes when** no failure at the chosen WCAG level on the changed pages.

```yaml
- type: custom
  name: accessibility-checker
  exec: shopfloor tool accessibility-checker check
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [W3C: easy checks](https://www.w3.org/WAI/test-evaluate/preliminary/)
- [axe rule: color contrast](https://dequeuniversity.com/rules/axe/4.8/color-contrast)
- [WAVE](https://wave.webaim.org/report)

## Building notes for the Design studio group

- **Possible building blocks:** Paper.js, OpenType.js, Yjs, Style Dictionary, React Flow
- **Do not write from scratch:** Font shaping, edit merging (Yjs)
- **What Shopfloor adds:** A design becomes code and tests in one pipeline, and drift between design and app is flagged.
