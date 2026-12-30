import { expect, test, type Page } from '@playwright/test'

const editor = (page: Page) => page.locator('.bn-editor')
const badge = (page: Page) => page.getByRole('status', { name: 'Save status' })
const saved = (page: Page) => expect(badge(page)).toHaveText('Saved')
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Sidebar' })

async function newPage(page: Page, title: string, body = '') {
  await page.goto('/')
  await page.getByRole('button', { name: 'New page' }).first().click()
  await expect(page.getByLabel('Page title')).toBeFocused()
  await page.keyboard.type(title)
  await expect(editor(page)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(editor(page)).toBeFocused()
  if (body) await page.keyboard.type(body)
  await expect(badge(page)).toHaveText('Saved')
}

let problems: string[] = []
test.beforeEach(({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
})
test.afterEach(() => expect(problems.filter((p) => !p.includes('409'))).toEqual([]))

test('a page survives a reload, with Markdown shortcuts and a slash command', async ({ page }) => {
  await newPage(page, 'Field notes', '# Heading')
  await page.keyboard.press('Enter')
  await page.keyboard.type('- first')
  await page.keyboard.press('Enter')
  await page.keyboard.type('second')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/callout')
  await page.getByRole('option', { name: /Callout/ }).click()
  await page.keyboard.type('Remember this')
  await saved(page)
  await page.reload()
  await expect(page.getByLabel('Page title')).toHaveValue('Field notes')
  await expect(editor(page).locator('h1')).toHaveText('Heading')
  await expect(editor(page).locator('[data-content-type=bulletListItem]')).toHaveCount(2)
  await expect(editor(page).locator('.orbit-callout')).toHaveText('Remember this')
})

test('closing the window right after typing loses nothing', async ({ page, context }) => {
  await newPage(page, 'Hasty')
  const url = page.url()
  await page.keyboard.type('typed at the last moment')
  await page.close({ runBeforeUnload: true })
  const again = await context.newPage()
  await again.goto(url)
  await expect(editor(again)).toContainText('typed at the last moment')
})

test('edits made while the server is unreachable are kept and saved later', async ({ page }) => {
  await newPage(page, 'Offline')
  await page.route('**/api/v1/pages/*', (r) =>
    r.request().method() === 'PUT' ? r.abort() : r.continue(),
  )
  await page.keyboard.type('written offline')
  await expect(badge(page)).toContainText('Not saved')
  await page.unroute('**/api/v1/pages/*')
  await expect(badge(page)).toHaveText('Saved', { timeout: 15_000 })
  problems = problems.filter((p) => !p.includes('ERR_FAILED'))
  await page.reload()
  await expect(editor(page)).toContainText('written offline')
})

test('two windows never overwrite each other silently', async ({ page, context }) => {
  await newPage(page, 'Shared', 'base')
  const other = await context.newPage()
  await other.goto(page.url())
  await editor(other).click()
  await other.keyboard.press('Meta+ArrowDown')
  await other.keyboard.type(' theirs')
  await expect(badge(other)).toHaveText('Saved')
  await editor(page).click()
  await page.keyboard.press('Meta+ArrowDown')
  await page.keyboard.type(' mine')
  await expect(page.getByRole('alert')).toContainText('changed in another window')
  await page.getByRole('button', { name: 'Keep my text' }).click()
  await expect(badge(page)).toHaveText('Saved')
  await page.getByRole('button', { name: 'Page actions' }).click()
  await page.getByRole('menuitem', { name: 'Version history' }).click()
  await expect(page.getByRole('dialog')).toContainText('base theirs')
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(editor(page)).toContainText('base theirs')
})

test('pages nest, move by dragging, and come back from the trash', async ({ page }) => {
  await newPage(page, 'Parent')
  await newPage(page, 'Loose')
  const link = (name: string) => sidebar(page).getByRole('link', { name, exact: true })
  const from = (await link('Loose').boundingBox())!
  const to = (await link('Parent').boundingBox())!
  await page.mouse.move(from.x + 40, from.y + 14)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 20, { steps: 8 })
  await page.mouse.move(to.x + 40, to.y + 14, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Parent')

  await link('Parent').hover()
  await page.getByRole('button', { name: 'Actions for Parent' }).click()
  await page.getByRole('menuitem', { name: 'Move to trash' }).click()
  await expect(link('Parent')).toBeHidden()
  await expect(page).toHaveURL('/')
  await page.getByRole('link', { name: 'Trash' }).click()
  await page.getByRole('listitem').filter({ hasText: 'Parent' }).getByText('Restore').click()
  await expect(link('Parent')).toBeVisible()
})

test('mentions link pages both ways', async ({ page }) => {
  await newPage(page, 'Destination')
  await newPage(page, 'Origin', 'see @Desti')
  await page.getByRole('option', { name: 'Destination' }).click()
  await saved(page)
  await editor(page).getByRole('link', { name: 'Destination' }).click()
  await expect(page.getByLabel('Page title')).toHaveValue('Destination')
  await expect(page.getByText('Linked from 1 page')).toBeVisible()
})

test('the command palette finds text by keyboard alone', async ({ page }) => {
  await newPage(page, 'Astronomy', 'Ganymede is the largest moon')
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Meta+k')
  await page.keyboard.type('ganym')
  await expect(page.getByRole('option', { name: /Astronomy/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Page title')).toHaveValue('Astronomy')
})

test('theme and name persist', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Dark' }).click()
  await page.getByLabel('Your name').fill('Ada')
  await page.getByLabel('Your name').press('Enter')
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ada')
  await page.goto('/settings')
  await page.getByRole('button', { name: 'System' }).click()
})

test('images upload into a page and backups can be made', async ({ page }) => {
  await newPage(page, 'Pictures', '/image')
  await page.getByRole('option', { name: /Image/ }).first().click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByText('Upload image').last().click()
  await (await chooser).setFiles('public/icons/icon-192.png')
  await expect(editor(page).locator('img')).toHaveJSProperty('naturalWidth', 192)
  await saved(page)
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Back up now' }).click()
  await expect(page.getByText('Backup saved and verified')).toBeVisible()
})

test.describe('without the service worker, which would answer before the test can', () => {
  test.use({ serviceWorkers: 'block' })
  test('Enter in the title reaches the editor even when it loads slowly', async ({ page }) => {
    let delayed = false
    await page.route('**/assets/Editor-*.js', async (route) => {
      delayed = true
      await new Promise((r) => setTimeout(r, 1500))
      await route.continue()
    })
    await page.goto('/')
    await page.getByRole('button', { name: 'New page' }).first().click()
    await page.getByLabel('Page title').fill('Slow')
    await page.getByLabel('Page title').press('Enter')
    await expect(editor(page)).toBeFocused()
    await page.keyboard.type('body text')
    await expect(editor(page)).toContainText('body text')
    expect(delayed).toBe(true)
  })
})

test('tags on a page are kept, looked up and removed', async ({ page }) => {
  await newPage(page, 'Tagged heron')
  const add = page.getByLabel('Add a tag')
  await add.fill('wetland')
  await add.press('Enter')
  await expect(page.getByRole('button', { name: 'Remove tag wetland' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'wetland', exact: true }).click()
  await expect(page.getByRole('option', { name: /Tagged heron/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Remove tag wetland' }).click()
  await expect(page.getByRole('button', { name: 'Remove tag wetland' })).toHaveCount(0)
})

test('the knowledge graph shows why things are connected', async ({ page }) => {
  await newPage(page, 'Quokka diary')
  const add = page.getByLabel('Add a tag')
  await add.fill('marsupials')
  await add.press('Enter')
  await expect(page.getByRole('button', { name: 'Remove tag marsupials' })).toBeVisible()
  await sidebar(page).getByRole('button', { name: 'More', exact: true }).click()
  await sidebar(page).getByRole('link', { name: 'Knowledge' }).click()
  await page.getByLabel('Find in the graph').fill('quokka')
  await page.getByLabel('Find in the graph').press('Enter')
  const about = page.getByRole('complementary', { name: 'About the selection' })
  await expect(about.getByRole('heading', { name: 'Quokka diary' })).toBeVisible()
  await expect(about.getByText('The page has the tag')).toBeVisible()
  await about.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByLabel('Page title')).toHaveValue('Quokka diary')
})
