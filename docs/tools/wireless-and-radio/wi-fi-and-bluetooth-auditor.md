# Wi-Fi and Bluetooth auditor

Checks the security of wireless networks you are authorized to test.

- **Group:** Wireless and radio, Electrical engineering
- **Who uses it:** Red team, IT staff
- **Existing products:** Aircrack-ng, Kismet, Ekahau
- **Status:** Selected, not built

## What it must do

- List nearby networks and devices with strength and security.
- Find weak settings on authorized networks.
- Map coverage on a floor plan.
- Notice unknown access points.
- Check a supplied handshake against a password list offline.

**It is finished when** a test network with an old security setting is flagged, and its corrected version passes.

## How it interacts with the system

- **Receives:** `host`, `case`
- **Produces:** `finding`, `dataset`, `diagram`
- **Saves:** Results are in the engagement or the user's own network records.
- **Limits and approvals:** Active tests run only against networks in the authorized list. It does not disconnect other people's devices.
- **Works with:** [Engagement manager](../security-engagement-workspace/engagement-manager.md), [Radio signal viewer](../wireless-and-radio/radio-signal-viewer.md), [Network discovery scanner](../security-engagement-workspace/network-discovery-scanner.md)

## How it is used in a pipeline

A monthly survey compares the office networks with the approved list and reports unknown ones.

**The step passes when** no weak setting and no unknown access point on the approved network names.

```yaml
- type: custom
  name: wi-fi-and-bluetooth-auditor
  exec: shopfloor tool wi-fi-and-bluetooth-auditor survey
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [Kismet: introduction](https://www.kismetwireless.net/docs/readme/intro/kismet/)
- [bettercap: a first session with your own devices](https://www.bettercap.org/project/getting-started/)

## Building notes for the Wireless and radio group

- **Possible building blocks:** scikit-rf
- **Do not write from scratch:** Signal processing, field solvers
- **What Shopfloor adds:** Shares waveform views with the Circuit lab.
