import { expect, it } from 'vitest'
import { exampleCapture, examplePackets } from '../example'
import { follow } from '../follow'
import { indexOf } from '../testing'
import { troublesOf } from '../troubles'

const talkTo = (index: ReturnType<typeof indexOf>, port: number): number => index.talks.findIndex((t) => t.aPort === port)

it('reads a conversation from start to end, without what was sent twice', () => {
  const index = indexOf(exampleCapture())
  const { said, isEncrypted, sent } = follow(index, talkTo(index, 51000))
  expect(isEncrypted).toBe(false)
  expect(said.map((s) => [s.side, (s.text ?? '').split('\r\n')[0]])).toEqual([[0, 'GET /winter HTTP/1.1'], [1, 'HTTP/1.1 200 OK'], [0, expect.stringMatching(/^GET \//)], [1, 'HTTP/1.1 404 Not Found']])
  expect(sent[0] + sent[1]).toBe(said.reduce((sum, s) => sum + s.bytes.length, 0))
  // The one where a packet got lost and came again
  const again = follow(index, talkTo(index, 51001))
  expect(again.said.some((s) => s.missing != null)).toBe(false)
  for (const { text } of again.said.filter((s) => s.side === 1 && s.text != null)) {
    const [head, body] = (text ?? '').split('\r\n\r\n')
    expect(body).toHaveLength(Number(/Content-Length: (\d+)/.exec(head)?.[1]))
  }
})

it('marks what is missing', () => {
  // Without the second packet that has a part of the page
  const packets = examplePackets()
  const whole = indexOf(packets)
  const talk = talkTo(whole, 51000)
  const parts = packets.map((_, i) => i).filter((i) => whole.packets.talk[i] === talk && whole.packets.fromPort[i] === 80 && packets[i].bytes.length > 1000)
  const index = indexOf(packets.filter((_, i) => i !== parts[1]))
  const { said } = follow(index, talkTo(index, 51000))
  expect(said.filter((s) => s.missing != null).map((s) => s.missing)).toEqual([packets[parts[1]].bytes.length - 54])
  expect(troublesOf(index.talks[talkTo(index, 51000)]).map((t) => t.id)).toContain('missing')
})
