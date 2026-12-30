import { closeSync, openSync, writeFileSync, writeSync } from 'fs'
import path from 'path'
import { expect, type Locator, type Page } from '@playwright/test'
import { exampleCapture } from '../src/shared/capture/example'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

async function open(page: Page, projectDir: string): Promise<void> {
  await page.evaluate(async (dir) => {
    const project = await window.shopfloor.projects.register(dir)
    window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
    window.location.hash = `#/projects/${project.id}/tools/packet-analyzer`
  }, projectDir)
}
const shot = async (page: Page, name: string): Promise<void> => {
  if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/packets-${name}.png` })
}

/** Only the conversations that fit are on the page, which are few in a small window. */
async function scrollToTalk(page: Page, name: RegExp): Promise<Locator> {
  const list = page.getByRole('complementary', { name: 'Conversations' }).getByRole('list')
  const button = list.getByRole('button', { name })
  await list.hover()
  await expect(async () => {
    if ((await button.count()) === 0) await page.mouse.wheel(0, 150)
    await expect(button).toBeVisible({ timeout: 300 })
  }).toPass({ timeout: 15_000 })
  return button
}

test('a person opens a capture and finds the packet that refused a connection', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  writeFileSync(path.join(projectDir, 'garden.pcapng'), exampleCapture())
  writeFileSync(path.join(projectDir, 'damaged.pcapng'), exampleCapture().subarray(0, 3000))
  try {
    await open(page, projectDir)
    // It only records once the person says that they may
    await page.getByRole('button', { name: 'Record', exact: true }).click()
    const record = page.getByRole('dialog', { name: 'Record network traffic' })
    await expect(record).toBeVisible()
    await shot(page, 'record')
    const isReady = (await record.getByRole('checkbox').count()) > 0
    if (isReady) {
      await expect(record.getByRole('button', { name: 'Record' })).toBeDisabled()
      await record.getByRole('checkbox').check()
      await expect(record.getByRole('button', { name: 'Record' })).toBeEnabled()
    }
    // The system asks for a password, which nobody can type in a test, but an administrator is not asked
    if (isReady && process.getuid?.() === 0) {
      await record.getByRole('button', { name: 'Record' }).click()
      await expect(page.getByText(/^Recording from .*, 0:0[1-9]$/)).toBeVisible()
      await shot(page, 'recording')
      await page.getByRole('button', { name: 'Stop' }).click()
      await expect(page.getByText(/Recorded .*\.pcap/)).toBeVisible()
      await shot(page, 'recorded')
      await page.getByRole('button', { name: 'All captures' }).click()
      await expect(page.getByRole('list', { name: 'Captures' })).toContainText('Kept by Shopfloor')
    } else await page.keyboard.press('Escape')

    await page.getByRole('button', { name: /^garden\.pcapng/ }).click()
    await expect(page.getByText(/conversations failed/)).toBeVisible()
    const packets = page.getByRole('grid', { name: 'Packets' })
    await expect(packets.getByRole('row').nth(1)).toContainText('ARP')
    await shot(page, 'open')
    await page.getByText('Refused').first().click()
    await expect(packets.getByRole('row')).toHaveCount(3)
    await expect(packets.getByRole('row').nth(1)).toContainText('39')
    await packets.focus()
    await page.keyboard.press('End')
    const details = page.getByRole('complementary', { name: 'Packet details' })
    await expect(details).toContainText('Refuses the connection')
    await details.getByRole('button', { name: /^Flags/ }).first().click()
    await expect(page.getByRole('region', { name: 'Bytes' }).locator('.bg-text').first()).toBeVisible()
    await shot(page, 'refused')

    // What went wrong is in words, and leads to the packet
    const problems = page.getByRole('list', { name: 'Problems' })
    await expect(problems).toContainText('it takes no connections on port 80')
    await (await scrollToTalk(page, /^192\.168\.1\.20:51001/)).click()
    await page.getByRole('button', { name: 'What they said' }).click()
    await expect(page.getByRole('list', { name: 'Messages' })).toContainText('Kale, leeks')
    await shot(page, 'conversation')
    await problems.getByRole('button', { name: /^Packet/ }).first().click()
    await expect(packets.getByRole('row', { selected: true })).toContainText('Sent again')
    await shot(page, 'problem')

    // The filter helps while it is typed, says what is wrong, and works on what a packet has
    await page.getByRole('complementary', { name: 'Conversations' }).getByRole('list').hover()
    await page.mouse.wheel(0, -2000)
    await page.getByRole('button', { name: /^All packets/ }).click()
    const filter = page.getByRole('combobox', { name: 'Filter packets' })
    await filter.pressSequentially('http.resp')
    await expect(page.getByRole('option').first()).toContainText('http.response')
    await shot(page, 'suggestions')
    await page.getByRole('option', { name: /^http\.response\.code/ }).click()
    await filter.pressSequentially('>= 400')
    await expect(packets.getByRole('row')).toHaveCount(2)
    await expect(packets.getByRole('row').nth(1)).toContainText('404')
    await filter.fill('ip.adr == 192.0.2.80')
    await expect(page.getByText('Did you mean ip.addr?')).toBeVisible()
    await shot(page, 'mistake')
    await filter.fill('dns')
    await expect(packets.getByRole('row').nth(1)).toContainText('Looks up')
    await details.getByRole('button', { name: /^Name garden\.example/ }).first().click()
    await details.getByRole('button', { name: 'Find packets with this' }).click()
    await expect(filter).toHaveValue('dns.qry.name == "garden.example"')
    await expect(packets.getByRole('row')).toHaveCount(3)

    await page.getByRole('button', { name: 'All captures' }).click()
    await page.getByRole('button', { name: /^damaged\.pcapng/ }).click()
    await expect(page.getByText(/The file is cut off in packet \d+/)).toBeVisible()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('the app goes on while a large capture is read', async ({ page, electronApp }) => {
  test.setTimeout(400_000)
  const { projectDir, cleanup } = await createTempProject()
  // The same packets again and again. BIG_CAPTURE_MB=1000 tries it with a gigabyte.
  const [whole, mb] = [exampleCapture(), Number(process.env.BIG_CAPTURE_MB ?? 60)]
  const file = openSync(path.join(projectDir, 'large.pcapng'), 'w')
  const part = Buffer.concat(Array.from({ length: Math.ceil(4e6 / whole.length) }, () => whole))
  for (let written = 0; written < mb * 1e6; written += part.length) writeSync(file, part)
  closeSync(file)
  try {
    await open(page, projectDir)
    await page.evaluate(() => {
      const state = window as unknown as { longest: number; last: number }
      state.longest = 0
      state.last = performance.now()
      setInterval(() => {
        state.longest = Math.max(state.longest, performance.now() - state.last)
        state.last = performance.now()
      }, 10)
    })
    await page.getByRole('button', { name: /^large\.pcapng/ }).click()
    // The main part of the app answers in the meantime
    const longest = await page.evaluate(async () => {
      let slowest = 0
      while (document.querySelector('[role=grid]') == null) {
        const start = performance.now()
        await window.shopfloor.app.getVersion()
        slowest = Math.max(slowest, performance.now() - start)
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      return { main: slowest, page: (window as unknown as { longest: number }).longest }
    })
    expect(longest.main).toBeLessThan(1000)
    expect(longest.page).toBeLessThan(1000)
    const packets = page.getByRole('grid', { name: 'Packets' })
    await packets.focus()
    await page.keyboard.press('End')
    const count = Number(await packets.getAttribute('aria-rowcount')) - 1
    await expect(packets.getByRole('row', { selected: true })).toContainText(String(count))
    // Filters look at every packet, and stay quick
    const took: Record<string, { first: number; all: number; found: number }> = {}
    for (const filter of ['dns', 'shop.example', 'tcp.flags.reset == 1']) {
      await page.getByRole('combobox', { name: 'Filter packets' }).fill('')
      await page.keyboard.press('Enter')
      await expect(packets).toHaveAttribute('aria-rowcount', String(count + 1))
      const began = Date.now()
      await page.getByRole('combobox', { name: 'Filter packets' }).fill(filter)
      await page.keyboard.press('Enter')
      // The first ones show at once, and the rest follow
      const rows = async (): Promise<number> => Number(await packets.getAttribute('aria-rowcount')) - 1
      await expect.poll(rows, { intervals: [50], timeout: 90_000 }).toBeLessThan(count)
      const first = Date.now() - began
      let [last, since] = [-1, Date.now()]
      while (Date.now() - since < 1000) {
        const now = await rows()
        if (now !== last) {
          last = now
          since = Date.now()
        }
        await page.waitForTimeout(50)
      }
      expect(first, filter).toBeLessThan(5000)
      took[filter] = { first, all: since - began, found: last }
    }
    process.stdout.write(`${JSON.stringify({ count, longest, took })}\n`)
    await shot(page, 'large')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a person learns how a web page reaches their computer', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    await open(page, projectDir)
    await page.getByRole('main').getByRole('button', { name: 'Learn', exact: true }).click()
    const lesson = page.getByRole('complementary', { name: 'Lesson' })
    const next = lesson.getByRole('button', { name: /^(Next|Finish)$/ })
    const did = async (): Promise<void> => {
      await expect(lesson.getByText('You did it')).toBeVisible()
      await next.click()
    }
    const packets = page.getByRole('grid', { name: 'Packets' })
    const talks = page.getByRole('complementary', { name: 'Conversations' })
    await next.click()
    await expect(next).toBeDisabled()
    await lesson.getByRole('button', { name: 'Open the sample capture' }).click()
    await expect(page.getByText(/^garden-and-shop\.pcapng/).or(page.getByText('garden-and-shop.pcapng'))).toBeVisible()
    await shot(page, 'lesson-sample')
    await did()
    await packets.getByText('garden.example (A) is 192.0.2.80').click()
    await did()
    await (await scrollToTalk(page, /^192\.168\.1\.20:51000/)).click()
    await did()
    await page.getByRole('button', { name: 'What they said' }).click()
    await shot(page, 'lesson-read')
    await did()
    await talks.getByRole('list').hover()
    await page.mouse.wheel(0, -2000)
    await (await scrollToTalk(page, /^192\.168\.1\.20:51003/)).click()
    await did()
    await expect(next).toBeDisabled()
    await page.getByRole('list', { name: 'Problems' }).getByRole('button', { name: /^Packet/ }).click()
    await shot(page, 'lesson-why')
    await did()
    await next.click()
    await talks.getByRole('list').hover()
    await page.mouse.wheel(0, -2000)
    await talks.getByRole('button', { name: /^All packets/ }).click()
    await page.getByPlaceholder(/^Filter/).fill('shop.example')
    await expect(packets.getByRole('row')).toHaveCount(3)
    await did()
    await next.click()
    await expect(lesson.getByText('You finished this lesson.')).toBeVisible()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
