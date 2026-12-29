// Renders the app icons from public/logo.svg. Run from frontend/: node ../scripts/make-icons.mjs
import { mkdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(`${process.cwd()}/package.json`)
const { chromium } = require('@playwright/test')
const svg = await readFile('public/logo.svg', 'utf8')
await mkdir('public/icons', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
// [file, size, share of the canvas the logo fills, square background]
const icons = [
  ['icon-192.png', 192, 1, false],
  ['icon-512.png', 512, 1, false],
  ['icon-maskable-512.png', 512, 0.8, true],
  ['apple-touch-icon.png', 180, 1, true],
]
for (const [file, size, fill, square] of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(
    `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${square ? '#11111B' : 'transparent'}">
     <div style="width:${fill * 100}vw;height:${fill * 100}vw">${svg}</div></body>`,
  )
  await page.screenshot({ path: `public/icons/${file}`, omitBackground: true })
  await page.close()
}
await browser.close()
