import { EXAMPLE_NAME } from '@shared/capture/example'
import { defineLesson } from './lesson'

export interface PacketLessonState {
  /** The name of the capture that is open. */
  capture?: string
  /** The conversation that is selected. */
  talk?: { a: string; b: string }
  /** What the two sides said is shown. */
  isReading?: boolean
  /** The packet that is selected, with what it does. */
  packet?: { no: number; info: string }
  filter?: string
}

const isSample = ({ capture }: PacketLessonState): boolean => capture === EXAMPLE_NAME
const isTalkTo = (now: PacketLessonState, server: string): boolean => isSample(now) && now.talk?.b === server
const WEBSITE = '192.0.2.80:80'
const SHOP = '198.51.100.7:80'

export const packetsWebPage = defineLesson<PacketLessonState>({
  id: 'packet-analyzer-web-page',
  tool: 'packet-analyzer',
  title: 'See how a web page reaches your computer',
  level: 'beginner',
  minutes: 10,
  steps: [
    {
      title: 'Everything travels in packets',
      text: 'When you open a web page, it doesn’t arrive in one piece. Computers cut everything they send into small packets. Each packet has the address of who sent it and of who should get it, like a letter. A recording of packets is called a capture. The Packet analyzer opens it, so that you can see what computers really said.'
    },
    {
      title: 'Open the sample',
      text: 'Somebody opened two web pages about gardening, and then a shop that didn’t open. We made a capture of that. The button puts it in your project and opens it.',
      make: 'Open the sample capture',
      hint: 'Waiting for the sample capture',
      done: isSample
    },
    {
      title: 'First, ask for the address',
      text: 'The list shows one packet in each row, the oldest at the top. This person typed garden.example. But computers find each other by number, so theirs first had to ask for the number of that name. Asking for it is called DNS. Click on the packet that has the answer: "garden.example (A) is 192.0.2.80".',
      hint: 'Waiting for packet 4',
      done: (now) => isSample(now) && now.packet?.no === 4
    },
    {
      title: 'Then, say hello',
      text: 'On the left is a list of conversations. Each one is all packets between two computers. Choose the one from 192.168.1.20:51000 to 192.0.2.80:80. The first number is the person’s computer, and the second is the website. Look at the first three packets: one side opens a connection, the other agrees, and the first confirms. Only then do they talk.',
      hint: 'Waiting for the conversation from 192.168.1.20:51000',
      done: (now) => isTalkTo(now, WEBSITE) && now.talk?.a === '192.168.1.20:51000'
    },
    {
      title: 'Read the conversation',
      text: 'Now choose What they said, above the packets. You see the same packets put together as text. GET /winter is the question: please send me that page. 200 OK is the answer, with the page below it. This website uses http, so everybody on the way can read this. With https they would only see that you talked.',
      hint: 'Waiting for What they said',
      done: (now) => isTalkTo(now, WEBSITE) && now.isReading === true
    },
    {
      title: 'Find the one that failed',
      text: 'The shop didn’t open. Is the internet broken, the name wrong, or the shop closed? The capture knows. In the list on the left, conversations that failed are at the top with a red label. Choose one of them.',
      hint: 'Waiting for a conversation with 198.51.100.7',
      done: (now) => isTalkTo(now, SHOP)
    },
    {
      title: 'Find out why',
      text: 'Above the packets it says what went wrong, and which packet shows it. Choose that packet.',
      hint: 'Waiting for the packet that refuses the connection',
      done: (now) => isTalkTo(now, SHOP) && now.packet?.info.startsWith('Refuses the connection') === true
    },
    {
      title: 'What the packet tells you',
      text: 'The computer of the shop answered within a moment, so the internet works, and the computer is switched on. But it said no: no program there answers at port 80, where websites are. So the person can’t repair this at home. Whoever runs the shop has to start its website again. If no answer had come at all, you would look at the network instead.'
    },
    {
      title: 'Search in a capture',
      text: 'A real capture has thousands of packets. Choose All packets on the left, click on the field with "Filter" in it, and type shop.example. Two packets are left: the question for the address of the shop, and the answer. So the name was fine too.',
      hint: 'Waiting for shop.example in the filter',
      done: (now) => isSample(now) && now.talk == null && now.filter?.trim().toLowerCase() === 'shop.example'
    },
    {
      title: 'Now with your own computer',
      text: 'You followed a web page from its name to its text, and found out why another one failed. Record, at the top, makes a capture of your own computer. Only do that on a network that is yours, or whose owner allows it: a capture can hold what other people do.'
    }
  ]
})
