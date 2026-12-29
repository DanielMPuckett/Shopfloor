// Makes the app's icons from build/icon.svg. Run it with `node scripts/make-icons.mjs`
// after changing that file, and commit what it writes.
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { chromium } from '@playwright/test'

const folder = join(import.meta.dirname, '../build')
const svg = readFileSync(join(folder, 'icon.svg'), 'utf8')
// CHROMIUM is the path of another browser, for when Playwright's own isn't installed.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })

async function draw(size, margin = 0) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  const inner = size - 2 * margin
  await page.setContent(
    `<style>svg { position: absolute; left: ${margin}px; top: ${margin}px; width: ${inner}px; height: ${inner}px }</style>${svg}`
  )
  const image = await page.screenshot({ omitBackground: true })
  await page.close()
  return image
}

/** A Windows icon file: a list of the images, then the images. */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach(({ size, image }, index) => {
    const entry = 6 + 16 * index
    // 0 stands for 256.
    header.writeUInt8(size % 256, entry)
    header.writeUInt8(size % 256, entry + 1)
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(image.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += image.length
  })
  return Buffer.concat([header, ...images.map(({ image }) => image)])
}

const sizes = []
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) sizes.push({ size, image: await draw(size) })
writeFileSync(join(folder, 'icon.ico'), ico(sizes))
writeFileSync(join(folder, 'icon.png'), await draw(512))
// macOS icons have an empty edge.
writeFileSync(join(folder, 'icon-mac.png'), await draw(1024, 100))
await browser.close()
