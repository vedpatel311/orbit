import { expect, test, type Locator, type Page } from '@playwright/test'

let problems: string[] = []
test.beforeEach(({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
})
test.afterEach(() => expect(problems).toEqual([]))

async function drag(page: Page, from: Locator, x: number, y: number) {
  const box = (await from.boundingBox())!
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move((start.x + x) / 2, (start.y + y) / 2, { steps: 5 })
  await page.mouse.move(x, y, { steps: 5 })
  await page.mouse.up()
}
const add = async (page: Page, text: string) => {
  await page.getByLabel('Add a task').fill(text)
  await page.getByLabel('Add a task').press('Enter')
  await expect(page.getByLabel('Add a task')).toHaveValue('')
}

test('a task typed in plain words is understood, edited and kept', async ({ page }) => {
  await page.goto('/tasks')
  await page.getByLabel('Add a task').fill('Send invoice tomorrow #billing !high')
  await expect(page.getByText('Due tomorrow')).toBeVisible()
  await page.getByLabel('Add a task').press('Enter')
  await page.getByRole('button', { name: /^Send invoice/ }).click()
  const panel = page.getByRole('complementary', { name: 'Task details' })
  await expect(panel.getByLabel('Priority')).toHaveValue('3')
  await panel.getByLabel('Description').fill('Include the March hours')
  await panel.getByLabel('Add a subtask').fill('Check hours')
  await panel.getByLabel('Add a subtask').press('Enter')
  await expect(panel.getByRole('button', { name: 'Check hours' })).toBeVisible()
  await page.reload()
  await expect(panel.getByLabel('Description')).toHaveValue('Include the March hours')
  await expect(panel.getByText('billing')).toBeVisible()
})

test('a card moves between Kanban columns and stays there', async ({ page }) => {
  await page.goto('/tasks?view=board')
  await add(page, 'Paint the fence')
  const column = (name: string) => page.getByRole('region', { name, exact: true })
  const card = page.getByRole('button', { name: 'Paint the fence' }).last()
  const target = (await column('In progress').boundingBox())!
  await drag(page, card, target.x + target.width / 2, target.y + target.height - 10)
  await expect(column('In progress').getByText('Paint the fence')).toBeVisible()
  await page.reload()
  await expect(column('In progress').getByText('Paint the fence')).toBeVisible()
  await column('In progress').getByRole('checkbox', { name: 'Complete Paint the fence' }).click()
  await expect(column('Done').getByText('Paint the fence')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(column('To do').getByText('Paint the fence')).toBeVisible()
})

test('project progress follows its tasks and milestones', async ({ page }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Garden')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL(/projects\/\w+/)
  await add(page, 'Dig')
  await add(page, 'Plant')
  await page.getByLabel('Add a milestone').fill('First harvest')
  await page.getByLabel('Add a milestone').press('Enter')
  await page.getByRole('checkbox', { name: 'Complete Dig' }).click()
  await expect(page.getByText('1 of 2 tasks, 0 of 1 milestones done')).toBeVisible()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33')
  await expect(page.getByText('Completed Dig', { exact: false }).last()).toBeVisible()
})

test('calendar events are created, dragged and repeated', async ({ page }) => {
  await page.goto('/calendar?view=week&date=2027-03-10')
  const day = (iso: string) => page.locator(`[data-day="${iso}"]`)
  const wednesday = (await day('2027-03-10').boundingBox())!
  await day('2027-03-10').click({ position: { x: wednesday.width / 2, y: 10 * 48 + 2 } })
  await expect(page.getByLabel('Start time')).toHaveValue('10:00')
  await page.getByLabel('Event title').fill('Design review')
  await page.getByLabel('Repeat').selectOption('FREQ=WEEKLY')
  await page.getByRole('button', { name: 'Add event' }).click()
  const block = day('2027-03-10').getByRole('button', { name: /Design review/ })
  await expect(block).toBeVisible()
  // One day later and one hour further down, for this date only.
  const box = (await block.boundingBox())!
  await drag(page, block, box.x + box.width / 2 + wednesday.width, box.y + box.height / 2 + 48)
  await page.getByRole('button', { name: 'Only this one' }).click()
  await expect(day('2027-03-11').getByRole('button', { name: /Design review/ })).toBeVisible()
  await day('2027-03-11')
    .getByRole('button', { name: /Design review/ })
    .click()
  await expect(page.getByLabel('Start time')).toHaveValue('11:00')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(day('2027-03-17').getByRole('button', { name: /Design review/ })).toBeVisible()
})

test('a task dragged into the week blocks out its estimated time', async ({ page }) => {
  await page.goto('/tasks')
  await add(page, 'Write chapter today p1')
  await page.goto('/calendar?view=week&date=2027-05-05')
  const column = (await page.locator('[data-day="2027-05-05"]').boundingBox())!
  const task = page
    .getByRole('complementary', { name: 'Tasks to schedule' })
    .getByText('Write chapter')
  await drag(page, task, column.x + column.width / 2, 500)
  await expect(
    page.locator('[data-day="2027-05-05"]').getByRole('button', { name: /Write chapter/ }),
  ).toBeVisible()
})

test('dragging in the month view changes a due date', async ({ page }) => {
  const created = await page.request.post('/api/v1/tasks', {
    headers: { 'X-Orbit-Client': 'e2e' },
    data: { title: 'Movable', due_date: '2027-07-06' },
  })
  expect(created.ok()).toBe(true)
  await page.goto('/calendar?view=month&date=2027-07-01')
  const day = (iso: string) => page.locator(`[data-day="${iso}"]`)
  const chip = day('2027-07-06').getByRole('button', { name: 'Movable' })
  const box = (await chip.boundingBox())!
  const cell = (await day('2027-07-06').boundingBox())!
  await drag(page, chip, box.x + box.width / 2 + cell.width, box.y + box.height / 2 + cell.height)
  await expect(day('2027-07-14').getByRole('button', { name: 'Movable' })).toBeVisible()
})

test('the palette adds tasks, and Home shows and hides sections', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Meta+k')
  await page.keyboard.type('Water plants today')
  await page.getByRole('option', { name: /Add task/ }).click()
  const section = page.getByRole('region', { name: 'Today' })
  await expect(section.getByText('Water plants')).toBeVisible()
  await page.getByRole('button', { name: 'Choose sections' }).click()
  await page.getByRole('checkbox', { name: 'Today' }).click()
  await expect(section).toBeHidden()
  await page.getByRole('checkbox', { name: 'Today' }).click()
  await expect(section).toBeVisible()
})

test('an urgent task is explained under Next, and gets a time in the calendar', async ({
  page,
}) => {
  await page.goto('/tasks')
  await page.getByLabel('Add a task').fill('Polish the trombone in 3 days !high')
  await page.getByLabel('Add a task').press('Enter')
  await expect(page.getByText('Polish the trombone').first()).toBeVisible()
  await page.goto('/tasks?view=next')
  await expect(page.getByText('Due in 3 days, high priority')).toBeVisible()
  await page.getByText('Polish the trombone').click()
  const panel = page.getByRole('complementary', { name: 'Task details' })
  await panel.getByRole('button', { name: 'Find a time' }).click()
  await panel
    .getByRole('button', { name: /\d:\d\d/ })
    .last()
    .click()
  await expect(panel.getByRole('button', { name: 'Find a time' })).toBeVisible()
  await page.keyboard.press('Meta+k')
  await page.getByPlaceholder(/Search, run/).fill('Polish the trombone')
  // The task, its time in the calendar, and the offers to add or ask about it.
  await expect(page.getByRole('option', { name: /Polish the trombone/ })).toHaveCount(4)
})

test('an automation is switched on, runs by itself once, and can be deleted', async ({ page }) => {
  await page.goto('/automations')
  await page.getByRole('button', { name: 'New automation' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Tell the choir')
  await dialog.getByLabel('What starts it').selectOption('A task was completed')
  await dialog.getByRole('button', { name: 'Add a condition' }).click()
  await dialog.getByLabel('Value of condition 1').fill('anthem')
  await dialog.getByLabel('Title of action 1').fill('Tell the choir about {title}')
  await dialog.getByRole('button', { name: 'Save, switched off' }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'mentioning “anthem”' })
  await expect(row.getByRole('switch')).not.toBeChecked()
  await row.getByRole('switch').click()
  await expect(row.getByRole('switch')).toBeChecked()

  await page.goto('/tasks')
  for (const title of ['Learn the anthem', 'Buy hats']) {
    await page.getByLabel('Add a task').fill(title)
    await page.getByLabel('Add a task').press('Enter')
    await page.getByRole('checkbox', { name: `Complete ${title}` }).click()
  }
  await page.goto('/automations')
  const history = page.getByRole('region', { name: 'History' })
  await expect(
    history.getByText('Added the task “Tell the choir about Learn the anthem”'),
  ).toBeVisible({ timeout: 15_000 })
  await expect(history.getByText(/Buy hats/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Actions for Tell the choir' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('No automations yet')).toBeVisible()
})
