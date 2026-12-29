import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test, type Page } from '@playwright/test'

/** Speaks just enough of Ollama's API to be asked questions. */
let ollama: Server
let hold = false
test.beforeAll(async () => {
  ollama = createServer((request, response) => {
    if (request.url === '/api/tags')
      return response.end(JSON.stringify({ models: [{ name: 'qwen3.5:4b', size: 4e9 }] }))
    let asked = ''
    request.on('data', (chunk) => (asked += chunk))
    request.on('end', () => {
      const part = (content: string) =>
        response.write(JSON.stringify({ message: { content } }) + '\n')
      if (asked.includes('You help the user edit')) {
        part('The plan is **ready**.')
        return response.end(JSON.stringify({ done: true }) + '\n')
      }
      if (asked.includes('that the user still has to do')) {
        const exact_words = 'feed the ferrets by 4 May 2031'
        const task = { exact_words, title: 'feed the ferrets', date_words: '4 May 2031' }
        part(JSON.stringify({ tasks: [task] }))
        return response.end(JSON.stringify({ done: true }) + '\n')
      }
      part('The passport is in the **blue folder** [1].')
      if (!hold) return response.end(JSON.stringify({ done: true }) + '\n')
      const more = setInterval(() => part(' More.'), 300)
      response.on('close', () => clearInterval(more))
    })
  })
  await new Promise<void>((done) => ollama.listen(0, '127.0.0.1', done))
})
test.afterAll(() => {
  ollama.closeAllConnections()
  ollama.close()
})

const useFakeModel = async (page: Page) => {
  await page.goto('/settings')
  await page
    .getByLabel('Server address')
    .fill(`http://127.0.0.1:${(ollama.address() as AddressInfo).port}`)
  await page.getByLabel('Server address').press('Enter')
  await expect(page.getByText('Ready with qwen3.5:4b')).toBeVisible()
}

// One after the other: both point the same Orbit at the stand-in model.
test.describe.configure({ mode: 'serial' })

test('a question is answered with a source, kept, and can be stopped', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'New page' }).first().click()
  await page.getByLabel('Page title').fill('Zanzibar passport')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await useFakeModel(page)

  await page.goto('/ask')
  const question = page.getByRole('textbox', { name: 'Question' })
  await question.fill('Where is the Zanzibar passport?')
  await question.press('Enter')
  await expect(page.locator('strong', { hasText: 'blue folder' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Sources' })).toBeVisible()
  await expect(page.locator('p', { hasText: 'Where is the Zanzibar passport?' })).toHaveCount(1)

  // The next question can follow at once.
  hold = true
  await question.fill('And the Zanzibar passport copy?')
  await question.press('Enter')
  await expect(page.locator('strong', { hasText: 'blue folder' })).toHaveCount(2)
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByText('Stopped before the end.')).toBeVisible()

  await page.reload()
  await expect(page.locator('strong', { hasText: 'blue folder' })).toHaveCount(2)
  await page
    .getByRole('button', { name: /^Source 1: Zanzibar passport/ })
    .first()
    .click()
  await expect(page.getByLabel('Page title')).toHaveValue('Zanzibar passport')
})

test('help with writing is a preview first, then replaces in one undoable step', async ({
  page,
}) => {
  await useFakeModel(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New page' }).first().click()
  await page.getByLabel('Page title').fill('Draft')
  await page.getByLabel('Page title').press('Enter')
  const editor = page.locator('.bn-editor')
  await editor.pressSequentially('teh plan is redy')
  await page.keyboard.press('Shift+Home')
  await page.getByRole('button', { name: 'Work on this with AI' }).click()
  await page.getByRole('button', { name: 'Fix and clarify' }).click()
  await expect(page.getByRole('region', { name: 'Suggestion' })).toContainText('The plan is ready.')
  await expect(editor).toContainText('teh plan is redy')

  await page.getByRole('button', { name: 'Replace', exact: true }).click()
  await expect(editor).toContainText('The plan is ready.')
  await expect(editor).not.toContainText('teh plan')
  await expect(editor.locator('strong')).toHaveText('ready')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(editor).toContainText('teh plan is redy')
})

test('an agent reads a page, and its tasks wait to be accepted', async ({ page }) => {
  hold = false
  await useFakeModel(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New page' }).first().click()
  await page.getByLabel('Page title').fill('Ferret letter')
  await page.locator('.bn-editor').click()
  await page.keyboard.type('Please feed the ferrets by 4 May 2031.')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Page actions' }).click()
  await page.getByRole('menuitem', { name: 'Give to an agent' }).click()
  await expect(page.getByLabel('Agent', { exact: true })).toHaveValue(/./)
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByText(/^Done/)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('The passport is in')).toBeVisible()
  const ideas = page.getByRole('region', { name: 'Proposed tasks' })
  await ideas.getByRole('button', { name: 'Dismiss Feed the ferrets' }).click()
  await expect(ideas.getByRole('button', { name: 'Add Feed the ferrets' })).toHaveCount(0)
  await page.goto('/tasks')
  await expect(page.getByLabel('Add a task')).toBeVisible()
  await expect(page.getByText('Feed the ferrets')).toHaveCount(0)
})

test('tasks found in a page are added only when accepted', async ({ page }) => {
  hold = false
  await useFakeModel(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New page' }).first().click()
  await page.getByLabel('Page title').fill('Ferret club minutes')
  await page.locator('.bn-editor').click()
  await page.keyboard.type('I promised to feed the ferrets by 4 May 2031.')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Page actions' }).click()
  await page.getByRole('menuitem', { name: 'Find tasks with AI' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Title 1')).toHaveValue('Feed the ferrets')
  await expect(dialog.getByLabel('Due date 1')).toHaveValue('2031-05-04')
  await dialog.getByRole('button', { name: 'Add 1 task' }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto('/tasks')
  await expect(page.getByText('Feed the ferrets')).toBeVisible()
})

test('a living page rewrites its own part and leaves the rest alone', async ({ page }) => {
  hold = false
  await useFakeModel(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New page' }).first().click()
  await page.getByLabel('Page title').fill('What is going on')
  const editor = page.locator('.bn-editor')
  await editor.click()
  await page.keyboard.type('My own line')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Page actions' }).click()
  await page.getByRole('menuitem', { name: 'Keep up to date' }).click()
  await page.getByLabel('Agent').selectOption('Weekly review')
  await page.getByLabel('How often').selectOption('only when I refresh it')
  await page.getByRole('button', { name: 'Write it now' }).click()

  // The open page takes the new text over by itself.
  const written = editor.getByText('The passport is in')
  await expect(written).toHaveCount(1, { timeout: 15_000 })
  await expect(editor).toContainText('My own line')
  await expect(editor.getByRole('heading', { name: 'Sources' })).toHaveCount(1)

  // The editor saves the whole page again, and Orbit still knows its own part afterwards.
  await editor.getByText('My own line').click()
  await page.keyboard.press('End')
  await page.keyboard.type(', longer')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  const bar = page.getByRole('region', { name: 'Living page' })
  await bar.getByRole('button', { name: 'Refresh' }).click()
  await expect(bar.getByText('refreshing now')).toBeVisible()
  await expect(bar.getByText('refreshing now')).toHaveCount(0, { timeout: 15_000 })
  await expect(written).toHaveCount(1)
  await expect(editor.getByRole('heading', { name: 'Sources' })).toHaveCount(1)
  await expect(editor).toContainText('My own line, longer')

  await bar.getByRole('button', { name: 'Living page actions' }).click()
  await page.getByRole('menuitem', { name: 'Undo the last refresh' }).click()
  await expect(written).toHaveCount(1)
  // The page loads its text again after this, which closes a menu that is open.
  const stop = page.getByRole('menuitem', { name: 'Stop keeping it up to date' })
  await expect(async () => {
    await bar.getByRole('button', { name: 'Living page actions' }).click({ timeout: 2000 })
    await expect(stop).toBeVisible({ timeout: 1000 })
    await expect(page.getByRole('menuitem', { name: 'Undo the last refresh' })).toHaveCount(0)
    await page.waitForTimeout(500)
    await expect(stop).toBeVisible({ timeout: 100 })
  }).toPass()
  await stop.click()
  await expect(bar).toHaveCount(0)
  await expect(editor).toContainText('My own line, longer')
})
