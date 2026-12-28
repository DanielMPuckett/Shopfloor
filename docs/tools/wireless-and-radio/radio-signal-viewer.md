# Radio signal viewer

Shows, records and decodes radio signals.

- **Group:** Wireless and radio, Electrical engineering
- **Who uses it:** Radio engineers, Red team, hobbyists
- **Existing products:** GNU Radio, SDR#, MATLAB
- **Status:** Selected, not built

## What it must do

- Show a live spectrum and its history from common receivers.
- Record and replay signals.
- Decode common open signals such as FM and weather sensors.
- Mark and label signals.
- Build processing chains from blocks.

**It is finished when** a sample recording is shown and decoded to its known content.

## How it interacts with the system

- **Receives:** `host`, `waveform`
- **Produces:** `waveform`, `dataset`, `image`
- **Saves:** Recordings are large, so they stay in a local folder with frequency, time and settings.
- **Limits and approvals:** Receiving only in the first version. Rules on listening differ by country, and the tool reminds the user.
- **Works with:** [Wi-Fi and Bluetooth auditor](../wireless-and-radio/wi-fi-and-bluetooth-auditor.md), [Antenna and filter designer](../wireless-and-radio/antenna-and-filter-designer.md), [Signal and instrument viewer](../device-simulator/signal-and-instrument-viewer.md)

## How it is used in a pipeline

A device's radio signal is recorded, decoded and compared with what its firmware meant to send.

**The step passes when** the signal is on the right frequency and decodes without errors.

```yaml
- type: custom
  name: radio-signal-viewer
  exec: shopfloor tool radio-signal-viewer decode
```

The `shopfloor tool` command is planned and does not exist yet. See [how tools work in Shopfloor](../how-tools-work.md).

## See how it works

- [GNU Radio: what it is](https://wiki.gnuradio.org/index.php/Guided_Tutorial_Introduction)
- [Gqrx: practical tips](https://www.gqrx.dk/doc/practical-tricks-and-tips)

## Building notes for the Wireless and radio group

- **Possible building blocks:** scikit-rf
- **Do not write from scratch:** Signal processing, field solvers
- **What Shopfloor adds:** Shares waveform views with the Circuit lab.
