import { readFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'

test('a database is made, filled, moved on its board, filtered and exported', async ({ page }) => {
  await page.goto('/databases')
  await page.getByRole('button', { name: 'New database' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Plants')
  await dialog.getByRole('button', { name: 'Add a column' }).click()
  await dialog.getByLabel('Column name').last().fill('Watered')
  await dialog.getByLabel('Type of Watered').selectOption('Date')
  await dialog.getByRole('button', { name: 'Create' }).click()

  const add = page.getByLabel('Add a record')
  for (const name of ['Fern', 'Cactus']) {
    await add.fill(name)
    await add.press('Enter')
    await expect(page.getByLabel(`Name of ${name}`)).toHaveValue(name)
  }
  await page.getByLabel('Notes of Fern').fill('Likes shade')
  await page.getByLabel('Notes of Fern').press('Enter')
  await page.getByRole('button', { name: 'Status of Fern' }).click()
  await page.getByRole('button', { name: 'To do' }).click()
  await expect(page.getByRole('button', { name: 'Status of Fern' })).toContainText('To do')
  await page.getByLabel('Watered of Fern').fill('2031-05-04')
  await page.getByLabel('Watered of Fern').blur()
  // Changes are sent one after the other. The last one tells that all have arrived.
  const id = page.url().split('/').pop()!.split('?')[0]
  await expect
    .poll(async () => (await page.request.get(`/api/v1/databases/${id}`)).text())
    .toContain('2031-05-04')

  await page.reload()
  await expect(page.getByLabel('Notes of Fern')).toHaveValue('Likes shade')
  await expect(page.getByLabel('Watered of Fern')).toHaveValue('2031-05-04')

  await page.getByRole('button', { name: 'Board', exact: true }).click()
  const column = (name: string) => page.getByRole('region', { name })
  const card = column('To do').getByRole('button', { name: /^Fern/ })
  const from = (await card.boundingBox())!
  const to = (await column('Done').boundingBox())!
  await page.mouse.move(from.x + 20, from.y + 10)
  await page.mouse.down()
  await page.mouse.move(to.x + 60, to.y + 80, { steps: 8 })
  await page.mouse.up()
  await expect(column('Done').getByRole('button', { name: /^Fern/ })).toBeVisible()

  // Clicks don't count in the first moments after something was dropped.
  const table = page.getByRole('button', { name: 'Table', exact: true })
  await expect(async () => {
    await table.click()
    await expect(table).toHaveAttribute('aria-pressed', 'true', { timeout: 500 })
  }).toPass()
  await page.getByRole('button', { name: 'Filter' }).click()
  await page.getByRole('button', { name: 'Add a filter' }).click()
  await page.getByLabel('Column of filter 1').selectOption('Status')
  await page.getByLabel('Value of filter 1').selectOption('Done')
  await expect(page.getByLabel('Name of Cactus')).toHaveCount(0)
  await expect(page.getByLabel('Name of Fern')).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Database actions' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Export as CSV' }).click()
  const text = await readFile(await (await download).path(), 'utf8')
  expect(text).toContain('Fern,Done,Likes shade,2031-05-04')

  await page.goto('/')
  await page.getByRole('button', { name: /^Search/ }).click()
  await page.getByRole('combobox').fill('shade')
  await page.getByRole('option', { name: /Fern/ }).click()
  await expect(page.getByRole('dialog').getByLabel('Notes')).toHaveValue('Likes shade')
})

test('a CSV file becomes a database, and a column only loses values when told to', async ({
  page,
}) => {
  await page.goto('/databases')
  const buffer = Buffer.from('Title,Pages\nDune,412\nEmma,many\n')
  await page
    .getByLabel('CSV file')
    .setInputFiles({ name: 'Books.csv', mimeType: 'text/csv', buffer })
  await expect(page.getByLabel('Pages of Dune')).toHaveValue('412')
  await page.getByRole('button', { name: 'Pages', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Change column' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Type of Pages').selectOption('Number')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('alert')).toContainText('1 value doesn’t fit'.replace('’', "'"))
  await dialog.getByRole('button', { name: 'Change it anyway' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Pages of Dune')).toHaveValue('412')
  await expect(page.getByLabel('Pages of Emma')).toHaveValue('')
})
