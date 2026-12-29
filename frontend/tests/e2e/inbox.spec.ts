import { expect, test } from '@playwright/test'

test('a note is reviewed, filed as a task, and brought back', async ({ page }) => {
  await page.goto('/inbox')
  const box = page.getByLabel('Add to the inbox')
  await box.fill('Renew the kayak permit tomorrow')
  await box.press('Enter')
  await expect(box).toHaveValue('')
  const item = page.getByRole('listitem').filter({ hasText: 'Renew the kayak permit' })
  const heading = item.getByRole('button', { name: /Renew the kayak permit/ }).first()
  await expect(heading).toBeEnabled({ timeout: 15_000 })
  if ((await heading.getAttribute('aria-expanded')) === 'false') await heading.click()
  await expect(item.getByLabel('Due date', { exact: true })).not.toHaveValue('')

  // Nothing exists before it is accepted.
  await page.goto('/tasks')
  await expect(page.getByText('Renew the kayak permit')).toHaveCount(0)
  await page.goto('/inbox')
  if ((await heading.getAttribute('aria-expanded')) === 'false') await heading.click()
  await item.getByRole('button', { name: 'Create 1 task' }).click()
  await expect(page.getByText('Filed “Renew the kayak permit”')).toBeVisible()
  await expect(item).toHaveCount(0)
  await page.goto('/tasks')
  await expect(page.getByText('Renew the kayak permit').first()).toBeVisible()

  await page.goto('/inbox')
  await page.getByRole('button', { name: 'Done' }).click()
  await item.getByRole('button', { name: 'Move back to the inbox' }).click()
  await page.getByRole('button', { name: 'To sort' }).click()
  await expect(item).toBeVisible()
})

test('a file becomes a page with its text', async ({ page }) => {
  await page.goto('/inbox')
  await page.getByLabel('Files', { exact: true }).setInputFiles({
    name: 'walrus.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('walrus,weight\nOdobenus,1200\n'),
  })
  const item = page.getByRole('listitem').filter({ hasText: 'walrus.csv' })
  const heading = item.getByRole('button', { name: /walrus\.csv/ }).first()
  await expect(heading).toBeEnabled({ timeout: 15_000 })
  if ((await heading.getAttribute('aria-expanded')) === 'false') await heading.click()
  await expect(item.getByRole('region', { name: 'Contents' })).toContainText('Odobenus')
  await item.getByLabel('Title').fill('Walrus weights')
  await item.getByRole('button', { name: 'Create page' }).click()
  await expect(item).toHaveCount(0)
  await page.getByRole('button', { name: 'Done' }).click()
  await item.getByRole('button', { name: 'Page: Walrus weights' }).click()
  await expect(page.getByLabel('Page title')).toHaveValue('Walrus weights')
  await expect(page.getByRole('cell', { name: 'Odobenus' })).toBeVisible()
})
