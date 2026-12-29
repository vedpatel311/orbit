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
