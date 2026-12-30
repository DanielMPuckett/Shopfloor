# ADR-026: How Shopfloor records network traffic

## Status

Accepted

## Context

Every system only lets an administrator record from a network card. Shopfloor must not run as an administrator:
it runs agents, opens files of strangers and shows web pages. It also has to work without a purchase, a driver
that the person must find, or a program under the GPL inside Shopfloor.

## Decision

**A separate program that only records gets the rights, for one recording at a time.** Shopfloor starts it, and
reads the file afterwards as any other capture.

| System | Program | How it gets the rights | Must be installed |
| --- | --- | --- | --- |
| Windows 10 (2004) and newer | Packet Monitor | Windows asks for a yes | Nothing |
| macOS | tcpdump | macOS asks for an administrator's password | Nothing |
| Linux, when the person may record with Wireshark | dumpcap | It has them already | Nothing more |
| Other Linux | tcpdump | pkexec asks for the password | tcpdump, and pkexec where it is missing. Shopfloor says so |

- **The program keeps as little as it can.** On Linux tcpdump gives its rights up once the card is open. On
  macOS only tcpdump has them, and the file is written as the person. On Windows a short script has them, and
  records into a folder that only administrators can change. It is in `record-scripts.ts`.
- **A recording always ends.** It takes an hour at most, a gigabyte at most, and stops when the person says so.
  When Shopfloor ends in a normal way, it stops too.
- **The person says that they may record, each time.** In the app they tick a box, and nothing starts without
  it. In a pipeline the run asks before the step.
- **Windows records one card.** Packet Monitor shows a packet once for each part of Windows that it passes.
  With all cards on, every packet was there twice, and looked as if it had been sent again.

We did not choose Npcap, which Wireshark uses on Windows: its free licence doesn't let others ship it. A
native module for Node would give the rights to Shopfloor itself.

## Consequences

- The tests make real recordings on Windows, macOS and Linux on GitHub's computers. They send five packets and
  expect exactly five. There nobody has to type a password. The dialogs of the systems themselves were not tested.
- Windows can't record what stays inside the computer, so it isn't offered there.
- If Shopfloor crashes on macOS or Windows, a recording can go on until its time is over.
- A filter that another program has set in Packet Monitor would hide packets. Shopfloor then says so and
  doesn't record, because removing it could break that program's work.
