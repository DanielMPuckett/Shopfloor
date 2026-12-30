import { ACK, FIN, PSH, RST, SYN } from './transport'
import { tcpPacket, type Host, type PacketToWrite } from './write'

/** Writes both sides of a TCP connection, and keeps count of what each has sent. For examples and tests. */
export class TalkScript {
  readonly packets: PacketToWrite[] = []
  /** What each side sends next. */
  seq: [number, number] = [1000, 5000]
  constructor(
    readonly client: Host,
    readonly clientPort: number,
    readonly server: Host,
    readonly port: number,
    /** Nanoseconds since 1970. */
    public time: bigint
  ) {}
  wait(ms: number): this {
    this.time += BigInt(Math.round(ms * 1e6))
    return this
  }
  /** `side` 0 is the client. */
  packet(side: 0 | 1, flags: number, { content = [], seq = this.seq[side], window, options, isLost = false }: { content?: Uint8Array | readonly number[]; seq?: number; window?: number; options?: readonly number[]; isLost?: boolean } = {}): this {
    const [from, fromPort, to, toPort] = side === 0 ? [this.client, this.clientPort, this.server, this.port] : [this.server, this.port, this.client, this.clientPort]
    const bytes = tcpPacket(from, fromPort, to, toPort, { seq, ack: flags & ACK ? this.seq[1 - side] : 0, flags, window, content, options })
    if (!isLost) this.packets.push({ bytes, time: this.time })
    this.seq[side] = Math.max(this.seq[side], seq + content.length + (flags & (SYN | FIN) ? 1 : 0))
    return this
  }
  open(trip = 20): this {
    const options = [2, 4, 5, 0xb4, 4, 2, 1, 3, 3, 7, 1, 1]
    return this.packet(0, SYN, { options }).wait(trip).packet(1, SYN | ACK, { options }).wait(0.1).packet(0, ACK)
  }
  /** Sends bytes in packets of at most 1,400, and the other side confirms them. */
  say(side: 0 | 1, content: Uint8Array | readonly number[], trip = 20): this {
    for (let i = 0; i < content.length; i += 1400) this.packet(side, content.length - i > 1400 ? ACK : ACK | PSH, { content: content.slice(i, i + 1400) }).wait(0.2)
    return this.wait(trip / 2).packet(side === 0 ? 1 : 0, ACK)
  }
  close(): this {
    return this.packet(0, FIN | ACK).wait(10).packet(1, FIN | ACK).wait(0.1).packet(0, ACK)
  }
  breakOff(side: 0 | 1): this {
    return this.packet(side, RST | ACK)
  }
}
