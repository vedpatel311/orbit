import { expect, test, type Page } from '@playwright/test'

const card = (page: Page, text: string) =>
  page.getByRole('group', { name: `Card: ${text}`, exact: true })

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 })
  await page.mouse.up()
}
const place = async (page: Page, text: string) => {
  const box = (await card(page, text).boundingBox())!
  return { x: Math.round(box.x), y: Math.round(box.y), w: box.width, h: box.height }
}

test('cards are written, moved, connected, framed, undone and kept', async ({ page }) => {
  await page.goto('/canvas')
  await page.getByRole('button', { name: 'New canvas' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Holiday')
  await page.getByRole('button', { name: 'Create' }).click()

  const pane = page.locator('.react-flow__pane')
  for (const [text, x] of [
    ['Book the ferry', 120],
    ['Pack the tent', 480],
  ] as const) {
    await pane.dblclick({ position: { x, y: 160 } })
    await page.getByLabel('Card text').fill(text)
    await page.keyboard.press('Escape')
    await expect(card(page, text)).toBeVisible()
  }

  const before = await place(page, 'Book the ferry')
  await drag(page, { x: before.x + 60, y: before.y + 40 }, { x: 0, y: 100 })
  const y = async (text: string) => (await place(page, text)).y
  await expect.poll(() => y('Book the ferry')).toBeGreaterThan(before.y + 50)
  const moved = await y('Book the ferry')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => y('Book the ferry')).toBe(before.y)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(() => y('Book the ferry')).toBe(moved)

  // A line from the right side of one card to the other.
  await card(page, 'Book the ferry').hover()
  const a = await place(page, 'Book the ferry')
  const b = await place(page, 'Pack the tent')
  await drag(
    page,
    { x: a.x + a.w, y: a.y + a.h / 2 },
    { x: b.x - a.x - a.w, y: b.y + b.h / 2 - a.y - a.h / 2 },
  )
  await expect(page.locator('.react-flow__edge')).toHaveCount(1)

  // A frame takes its cards along.
  await page.locator('.react-flow__pane').click({ position: { x: 20, y: 20 } })
  await page.keyboard.press('ControlOrMeta+a')
  await page.getByRole('button', { name: 'Frame the selected cards' }).click()
  await page.getByLabel('Card text').fill('Before we go')
  await page.keyboard.press('Escape')
  const frame = page.getByRole('group', { name: 'Group: Before we go' })
  const f = (await frame.boundingBox())!
  const tent = await place(page, 'Pack the tent')
  await drag(page, { x: f.x + 30, y: f.y + 18 }, { x: 0, y: 60 })
  await expect.poll(() => y('Pack the tent')).toBeGreaterThan(tent.y + 25)
  const [carried, stays] = [await y('Pack the tent'), await y('Book the ferry')]
  expect(carried - stays).toBe(tent.y - moved)

  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.reload()
  await expect(frame).toBeVisible()
  await expect(page.locator('.react-flow__edge')).toHaveCount(1)
  await expect.poll(() => y('Pack the tent')).toBe(carried)

  await page.getByRole('button', { name: 'Organise' }).click()
  await page.getByRole('menuitem', { name: 'Turn into a page', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Before we go' })).toBeVisible()
  await expect(page.getByText('Pack the tent')).toBeVisible()
})

test('leaving right after a change loses nothing, and two windows do not overwrite each other', async ({
  page,
  context,
}) => {
  await page.goto('/canvas')
  await page.getByRole('button', { name: 'New canvas' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Shared')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('button', { name: 'Card', exact: true }).click()
  await page.getByLabel('Card text').fill('First thought')
  await page.getByRole('link', { name: 'Tasks', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible()
  await page.goBack()
  await expect(card(page, 'First thought')).toBeVisible()

  const other = await context.newPage()
  await other.goto(page.url())
  await expect(card(other, 'First thought')).toBeVisible()
  await card(page, 'First thought').click()
  await page.keyboard.press('ControlOrMeta+d')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await card(other, 'First thought').click()
  await other.keyboard.press('Delete')
  await expect(other.getByRole('alert')).toContainText('changed in another window')
  await other.getByRole('button', { name: 'Show that version' }).click()
  await expect(card(other, 'First thought')).toHaveCount(2)
})
