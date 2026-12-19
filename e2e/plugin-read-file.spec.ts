import { test, expect } from '@playwright/test'
import { E2E_PLUGIN_PAGE_PATH, E2E_PLUGIN_DATA_FILE, E2E_SKRIPT_ID } from '../scripts/seed-e2e.mjs'

/**
 * plugin.readFile (src/lib/plugin-read-file.ts): the seeded plugin on
 * E2E_PLUGIN_PAGE_PATH reads E2E_PLUGIN_DATA_FILE from its skript through the
 * host and prints a value from it; a second call asks for a missing file.
 * The file is uploaded here (real /api/upload → dev bucket), with a fresh
 * value each run so a stale cached copy would fail the test.
 */
test('a plugin reads an uploaded JSON file of its skript', async ({ page }) => {
  test.setTimeout(120_000)
  const value = `v${Date.now()}`
  const upload = await page.request.post('/api/upload', {
    multipart: {
      file: { name: E2E_PLUGIN_DATA_FILE, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ value })) },
      skriptId: E2E_SKRIPT_ID,
      overwrite: 'true',
    },
  })
  expect(upload.ok(), await upload.text()).toBe(true)

  await page.goto(E2E_PLUGIN_PAGE_PATH)
  const frame = page.frameLocator('iframe[srcdoc]').first()
  await expect(frame.locator('#out')).toHaveText(`VALUE ${value} application/json`, { timeout: 60_000 })
  await expect(frame.locator('#missing')).toHaveText(/ERROR readFile: file "does-not-exist.json" not found in this skript/)
})

test('plugin editor preview reads a locally picked test file', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/dashboard/plugins/edit/e2e/readfile-test')
  const frame = page.frameLocator('iframe[title="Plugin preview"]')
  // No test file yet: readFile answers with the preview hint.
  await expect(frame.locator('#out')).toHaveText(/ERROR readFile: no test file in the preview/, { timeout: 60_000 })
  await page.getByTestId('plugin-test-files').setInputFiles({
    name: 'e2e-plugin-data.json', mimeType: 'application/json', buffer: Buffer.from('{"value":"local"}'),
  })
  // Picking files restarts the preview, which then reads them.
  await expect(frame.locator('#out')).toHaveText('VALUE local application/json', { timeout: 30_000 })
  await expect(frame.locator('#missing')).toHaveText(/not found/)
})
