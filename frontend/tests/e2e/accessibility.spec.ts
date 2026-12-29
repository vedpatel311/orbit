import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const headers = { 'X-Orbit-Client': 'web' }

/** One of everything, so that no screen is empty. */
async function fill(page: Page) {
  const make = async (path: string, data: object) => {
    const response = await page.request.post(`/api/v1${path}`, { headers, data })
    expect(response.ok(), await response.text()).toBe(true)
    return response.json()
  }
  const text = [{ type: 'text', text: 'Bleed the radiators', styles: {} }]
  const content = [{ id: 'a', type: 'paragraph', props: {}, content: text, children: [] }]
  const note = await make('/pages', { title: 'Heating', content })
  const project = await make('/projects', { name: 'Warm house' })
  const due = new Date().toISOString().slice(0, 10)
  await make('/tasks', {
    title: 'Call the plumber',
    project_id: project.id,
    due_date: due,
    tags: ['home'],
  })
  await make('/calendar/events', { title: 'Boiler', all_day: true, start_date: due, end_date: due })
  await make('/inbox', { text: 'Ask about insulation' })
  const database = await make('/databases', {
    name: 'Rooms',
    properties: [
      {
        id: 's',
        name: 'State',
        type: 'select',
        options: [{ id: 'c', name: 'Cold', color: 'blue' }],
      },
    ],
  })
  await make(`/databases/${database.id}/records`, { title: 'Attic', values: { s: 'c' } })
  const canvas = await make('/canvases', { name: 'Ideas' })
  await make('/automations', {
    name: 'Save it',
    trigger: { kind: 'file_added' },
    actions: [{ kind: 'backup' }],
  })
  await page.request.post('/api/v1/files', {
    headers,
    multipart: {
      file: { name: 'rooms.txt', mimeType: 'text/plain', buffer: Buffer.from('attic') },
    },
  })
  return [
    '/',
    `/pages/${note.id}`,
    '/ask',
    '/inbox',
    '/tasks',
    '/projects',
    `/projects/${project.id}`,
    '/calendar',
    '/databases',
    `/databases/${database.id}`,
    '/canvas',
    `/canvas/${canvas.id}`,
    '/knowledge',
    '/files',
    '/agents',
    '/automations',
    '/trash',
    '/settings',
  ]
}

/** What the automatic checks find on the screen as it is. */
async function problems(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze()
  return violations.map((v) => {
    const places = v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`)
    return `${where} ${v.id} (${places.length}): ${places.slice(0, 3).join(' | ')}`
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`screens and dialogs pass the accessibility checks, ${colorScheme}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    const found: string[] = []
    for (const path of await fill(page)) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(300)
      found.push(...(await problems(page, path.replace(/[0-9a-f]{32}/, '…'))))
    }
    const opened = [
      ['/tasks', page.getByRole('button', { name: /^Call the plumber/ })],
      ['/files', page.getByRole('button', { name: /^rooms.txt/ })],
      ['/automations', page.getByRole('button', { name: 'New automation' })],
      ['/databases', page.getByRole('button', { name: 'New database' })],
      ['/agents', page.getByRole('button', { name: 'New agent' })],
      ['/', page.getByRole('button', { name: /^Search/ })],
    ] as const
    for (const [path, button] of opened) {
      await page.goto(path)
      await button.first().click()
      const details = page.getByRole('complementary', { name: 'Task details' })
      await expect(page.getByRole('dialog').or(details)).toBeVisible()
      await page.waitForTimeout(400)
      found.push(...(await problems(page, `dialog on ${path}`)))
    }
    expect(found).toEqual([])
  })
}

test('a task can be added and opened with the keyboard alone', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('heading', { level: 1 }).waitFor()
  await page.keyboard.press('Meta+k')
  await expect(page.getByRole('combobox')).toBeFocused()
  await page.keyboard.type('go to tasks')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/tasks/)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  const box = page.getByLabel('Add a task', { exact: true })
  for (let n = 0; n < 60 && !(await box.evaluate((e) => e === document.activeElement)); n++)
    await page.keyboard.press('Tab')
  await page.keyboard.type('Oil the hinges')
  await page.keyboard.press('Enter')
  const task = page.getByRole('button', { name: /^Oil the hinges/ }).first()
  await expect(task).toBeVisible()
  for (let n = 0; n < 60 && !(await task.evaluate((e) => e === document.activeElement)); n++)
    await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  const details = page.getByRole('complementary', { name: 'Task details' })
  await expect(details).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(details).toHaveCount(0)
  await expect(task).toBeFocused()
})
