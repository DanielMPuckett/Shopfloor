# ADR-025: How the Packet analyzer reads network protocols

## Status

Accepted

## Context

Wireshark reads about 3,000 protocols, but it is under the GPL. Shopfloor is under MIT and copies no GPL
code. The Packet analyzer has to work on Windows, macOS and Linux as soon as Shopfloor is installed, in the
app and in a pipeline, and packets come from strangers, so a damaged one must never stop it.

| Choice | License | What it reads | Speed on a 1 GB capture | Effort and limits |
| --- | --- | --- | --- | --- |
| Run the Wireshark that a person installed | GPL, as a separate program | About 3,000 protocols | 8.4 seconds for its list | Small, but nothing works until it is installed, and each version words things its own way |
| Ship gopacket (Go) or etherparse (Rust) | BSD and MIT | The layers below the application, and a few above | Not measured | A program for each system and processor to build, sign and update. HTTP, MQTT and most others are still ours to write |
| Kaitai Struct descriptions | A license for each description | Mostly file formats | Not measured | Can't follow a connection or put messages together |
| Packages on npm, such as `pcap` | MIT | Few protocols | Not measured | The best known was last released in 2020, and needs a compiler on the person's computer |
| Write the common ones ourselves | MIT | The 41 below | 4.1 seconds, with every connection followed | The most work, and rare protocols stay bytes |

## Decision

**We write the readers for the common protocols ourselves, in TypeScript, from their public standards.**
They are in `src/shared/capture`, so the app, `shopfloor tool` and the tests use the same ones.

The first version reads:

- **Files:** pcap and pcapng.
- **Networks:** Ethernet, VLAN, LLC, loopback, Linux's "any" card, bare IP, ARP, LLDP and STP.
- **Between addresses:** IPv4, IPv6, ICMP, ICMPv6, IGMP, GRE, TCP and UDP, also when a packet was split.
- **Names, addresses and time:** DNS, mDNS, LLMNR, DHCP, DHCPv6 and NTP.
- **Web:** HTTP/1, WebSocket and SSDP. TLS and QUIC, as far as they are open.
- **Devices:** MQTT, CoAP, Modbus and SNMP.
- **Terminals, mail and files:** SSH, Telnet, FTP, SMTP, POP, IMAP, TFTP and Syslog.

Everything else is shown as bytes.

- **A reader says at once what follows, and makes its fields only when somebody looks.** One pass over the
  file fills columns of numbers, which lists and filters use. A packet is read again when it is shown.
- **Messages are put together from their packets,** also when these came in another order. The packet that
  completes a message shows it.
- **Fields have the names that Wireshark uses,** such as `tcp.port`. People know them from its filters. The
  names are facts about its interface. No code, text or sample file of Wireshark is in Shopfloor.
- **The notes on a TCP connection,** such as "sent again", follow the rules in the Wireshark user's guide.
- **Nothing is decrypted.** A capture can hold the keys, but the first version doesn't use them.
- **Passwords are left out of lists and fields.** They stay in the bytes, because a person has to be able to
  see what went over the network.

## Consequences

- We compared 86 sample files of Wireshark's own tests, with 11,691 packets, with Wireshark 4.2. Many of
  these packets are strange on purpose. Of 348,000 values, 99.2% are the same. The rest are values that are
  only written in another way, things that Wireshark decrypts, and tunnels that Shopfloor doesn't read. The
  notes on connections, such as "sent again", differ on 5 packets of all these files.
- The sample files are not in this repository. The tests make their own packets.
- A test changes bytes of captures at random, 1,500 times. No packet may stop the reader.
- A million packets take about 300 MB of memory while a capture is open.
- A new protocol is one reader and one line in `protocols.ts`. If people need many rare ones, Shopfloor can
  still offer to use a Wireshark that they installed.
