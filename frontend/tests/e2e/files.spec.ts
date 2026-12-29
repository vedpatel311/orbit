import { expect, test } from '@playwright/test'

test('files are added, searched by content, put in a folder and with a page, and removed', async ({
  page,
}) => {
  const made = await page.request.post('/api/v1/pages', {
    data: { title: 'House notes' },
    headers: { 'X-Orbit-Client': 'web' },
  })
  expect(made.ok()).toBe(true)
  await page.goto('/files')
  const text = (name: string, body: string, mimeType = 'text/plain') => ({
    name,
    mimeType,
    buffer: Buffer.from(body),
  })
  await page
    .getByLabel('Files to add')
    .setInputFiles([
      text('boiler.txt', 'The boiler was serviced by a man called Quentin.'),
      text('prices.csv', 'Item,Price\nKettle,30\nToaster,25\n', 'text/csv'),
    ])
  await expect(page.getByText('2 files added')).toBeVisible()
  await page
    .getByLabel('Files to add')
    .setInputFiles([text('copy.txt', 'The boiler was serviced by a man called Quentin.')])
  await expect(page.getByText('1 already here')).toBeVisible()

  const row = (name: string) => page.getByRole('listitem').getByRole('button', { name })
  // Other tests add files too, so only these two count.
  for (const name of ['boiler.txt', 'prices.csv'])
    await expect(row(name)).not.toContainText('Reading…', { timeout: 15_000 })
  await page.getByLabel('Search files').fill('quentin')
  await expect(row('boiler.txt')).toBeVisible()
  await expect(row('prices.csv')).toHaveCount(0)

  await row('boiler.txt').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('The boiler was serviced')).toBeVisible()
  await dialog.getByLabel('Folder').fill('House')
  await dialog.getByLabel('Folder').press('Enter')
  await dialog.getByLabel('Put with a page or project').selectOption('House notes')
  await expect(dialog.getByRole('link', { name: 'House notes' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByLabel('Search files').fill('')
  await page.getByRole('button', { name: 'House', exact: true }).click()
  await expect(row('boiler.txt')).toBeVisible()
  await expect(row('prices.csv')).toHaveCount(0)
  await page.getByRole('button', { name: 'All', exact: true }).click()

  await row('prices.csv').click()
  await expect(dialog.getByRole('cell', { name: 'Kettle' })).toBeVisible()
  const download = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download' }).click()
  expect((await download).suggestedFilename()).toBe('prices.csv')
  await dialog.getByRole('button', { name: 'Move to trash' }).click()
  await expect(row('prices.csv')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row('prices.csv')).toBeVisible()
})
