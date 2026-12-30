import { expect, test, type Page } from '@playwright/test'

async function api(page: Page, method: string, path: string, data?: unknown) {
  const answer = await page.request.fetch(`/api/v1${path}`, {
    method,
    data,
    headers: { 'X-Orbit-Client': 'web' },
  })
  expect(answer.ok(), `${method} ${path}`).toBe(true)
  return answer.status() === 204 ? null : answer.json()
}

test('pages can be reached in a low window, below the menu', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 600 })
  await page.goto('/')
  await api(page, 'POST', '/projects', { name: 'Low window' })
  await api(page, 'POST', '/pages', { title: 'Reachable' })
  await page.reload()
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' })
  await expect(sidebar.getByRole('heading', { name: 'Pages' })).toBeInViewport()
  await expect(sidebar.getByRole('button', { name: 'New page' }).last()).toBeInViewport()

  const more = sidebar.getByRole('button', { name: 'More', exact: true })
  await expect(sidebar.getByRole('link', { name: 'Files' })).toHaveCount(0)
  await more.click()
  await sidebar.getByRole('link', { name: 'Files' }).click()
  await expect(page.getByRole('heading', { name: 'Files' })).toBeVisible()
  // Even with everything unfolded, the pages are a scroll away.
  await sidebar.getByRole('link', { name: 'Reachable' }).click()
  await expect(page.getByLabel('Page title')).toHaveValue('Reachable')
})

test('all tasks includes the completed ones', async ({ page }) => {
  await page.goto('/tasks')
  await page.getByLabel('Add a task').fill('Sweep the yard')
  await page.getByLabel('Add a task').press('Enter')
  await page.getByRole('checkbox', { name: 'Complete Sweep the yard' }).click()
  const completed = page.locator('section').filter({
    has: page.getByRole('heading', { name: /^Completed/ }),
  })
  await expect(completed.getByText('Sweep the yard')).toBeVisible()
  await page.reload()
  await expect(completed.getByText('Sweep the yard')).toBeVisible()
})

test('everything in the trash can be restored or deleted forever', async ({ page }) => {
  await page.goto('/')
  const upload = async (name: string) =>
    (await (
      await page.request.post('/api/v1/files', {
        headers: { 'X-Orbit-Client': 'web' },
        multipart: { file: { name, mimeType: 'text/plain', buffer: Buffer.from(name) } },
      })
    ).json()) as { id: string }
  const day = '2031-05-04T10:00:00Z'
  const kinds: [string, (title: string) => Promise<{ id: string }>][] = [
    ['/pages', (title) => api(page, 'POST', '/pages', { title })],
    ['/tasks', (title) => api(page, 'POST', '/tasks', { title })],
    ['/projects', (name) => api(page, 'POST', '/projects', { name })],
    ['/databases', (name) => api(page, 'POST', '/databases', { name })],
    ['/canvases', (name) => api(page, 'POST', '/canvases', { name })],
    ['/files', upload],
    [
      '/calendar/events',
      (title) =>
        api(page, 'POST', '/calendar/events', {
          title,
          starts_at: day,
          ends_at: day,
          timezone: 'UTC',
        }),
    ],
  ]
  for (const [path, make] of kinds)
    for (const fate of ['keep', 'lose'])
      await api(
        page,
        'DELETE',
        `${path}/${(await make(`${fate} ${path.split('/').pop()}.txt`)).id}`,
      )

  await page.goto('/trash')
  const row = (title: string) => page.getByRole('listitem').filter({ hasText: title })
  const main = page.getByRole('main')
  for (const [path] of kinds) {
    const name = `${path.split('/').pop()}.txt`
    await main
      .locator(row(`keep ${name}`))
      .getByRole('button', { name: 'Restore' })
      .click()
    await expect(main.locator(row(`keep ${name}`))).toHaveCount(0)
    await main
      .locator(row(`lose ${name}`))
      .getByRole('button', { name: 'Delete forever' })
      .click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete forever' }).click()
    await expect(main.locator(row(`lose ${name}`))).toHaveCount(0)
  }
  await expect(page.getByRole('alert')).toHaveCount(0)
  for (const [path] of kinds) {
    if (path === '/calendar/events') continue
    const text = JSON.stringify(await api(page, 'GET', path))
    expect(text).toContain(`keep ${path.split('/').pop()}.txt`)
    expect(text).not.toContain(`lose ${path.split('/').pop()}.txt`)
  }
})
