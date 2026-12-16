import { test, expect, request, type APIRequestContext, type Browser } from '@playwright/test'
import { gunzipSync } from 'zlib'
import { E2E_EXAM_PATH, E2E_EXAM_MARKER } from '../scripts/seed-e2e.mjs'

/**
 * Safe Exam Browser flow, end to end. Real SEB only runs on Windows/macOS/iPad;
 * the server recognises it solely by user agent (src/lib/seb.ts isSEBUserAgent),
 * so a browser context with an SEB user agent stands in for it.
 *
 * Covers the chain that broke unnoticed for two months in 2026:
 * 1. a student outside SEB gets the "SEB required" screen;
 * 2. its button fetches /download-link → sebs:// URL, which must carry the
 *    site (siteId='' made seb-config answer 400, SEB said "configuration
 *    resource not supported");
 * 3. the config served at that URL is a valid .seb file whose startURL opens
 *    the exam with a one-time seb_token;
 * 4. inside "SEB" the student lands on the exam without site navigation
 *    (sidebar links lead out of the exam);
 * 5. Hand in records the submission and ends the session.
 *
 * The seeded exam (scripts/seed-e2e.mjs) has unlockForAll, so no class setup.
 * The student is a nickname-login class member, like nickname-class.spec.ts.
 */

const SEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 SEB/3.9.0'

/** Decode a .seb file: gzip( "plnd" + gzip(plist XML) ) — src/lib/seb-file.ts. */
function decodeSeb(buf: Buffer): string {
  const outer = gunzipSync(buf)
  expect(outer.subarray(0, 4).toString()).toBe('plnd')
  return gunzipSync(outer.subarray(4)).toString('utf8')
}

async function newStudent(browser: Browser, baseURL: string, teacherRequest: APIRequestContext) {
  const created = await teacherRequest.post('/api/classes', {
    data: { name: `SEB e2e ${Date.now()}`, allowAnonymous: true },
  })
  expect(created.ok()).toBe(true)
  const { class: cls } = await created.json()
  await teacherRequest.patch(`/api/classes/${cls.id}`, { data: { nicknameLogin: true } })

  const ctx = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  const page = await ctx.newPage()
  const nickname = `Seb ${Date.now() % 100000}`
  await page.goto(`/join/${cls.inviteCode}`)
  await page.getByLabel('Nickname').fill(nickname)
  await page.getByLabel('Password', { exact: true }).fill('geheim123')
  await page.getByLabel('Repeat password').fill('geheim123')
  await page.getByRole('button', { name: 'Join class' }).click()
  await expect(page.getByText(`Welcome, ${nickname}!`)).toBeVisible({ timeout: 30_000 })
  return { ctx, page }
}

test('student opens a SEB exam: config link, config file, exam inside SEB, hand in', async ({ page: teacher, browser, baseURL }) => {
  test.setTimeout(300_000)
  const { ctx: studentCtx, page: student } = await newStudent(browser, baseURL!, teacher.request)

  // 1. Outside SEB: the gate screen.
  await student.goto(E2E_EXAM_PATH)
  const openButton = student.getByRole('button', { name: 'Open in Safe Exam Browser' })
  await expect(openButton).toBeVisible({ timeout: 60_000 })
  await expect(student.getByText(E2E_EXAM_MARKER)).toHaveCount(0)

  // 2. The button asks for a download link and then navigates to sebs://…
  // Chromium can't open sebs://, so read the URL from the link response.
  const linkResponse = student.waitForResponse((r) => r.url().includes('/download-link'))
  await openButton.click()
  const { url: sebsUrl } = await (await linkResponse).json() as { url: string }
  expect(sebsUrl).toMatch(/^sebs:\/\//)
  const siteId = new URL(sebsUrl.replace(/^sebs:/, 'http:')).searchParams.get('siteId')
  expect(siteId, 'sebs:// link must carry the siteId').toBeTruthy()

  // 3. What SEB fetches: same URL over http(s), no cookies.
  const configUrl = sebsUrl.replace(/^sebs:\/\/[^/]+/, baseURL!)
  const sebFetch = await request.newContext({ storageState: { cookies: [], origins: [] } })
  const configRes = await sebFetch.get(configUrl)
  expect(configRes.status(), await configRes.text().catch(() => '')).toBe(200)
  expect(configRes.headers()['content-type']).toContain('application/seb')
  const xml = decodeSeb(await configRes.body())
  const startUrl = xml.match(/<key>startURL<\/key>\s*<string>([^<]+)<\/string>/)?.[1]?.replace(/&amp;/g, '&')
  expect(startUrl).toBeTruthy()
  expect(startUrl).toContain(E2E_EXAM_PATH)
  expect(startUrl).toMatch(/[?&]seb_token=/)

  // 4. "Inside SEB": fresh context, SEB user agent, only the config's startURL.
  const seb = await browser.newContext({ baseURL, userAgent: SEB_UA, storageState: { cookies: [], origins: [] } })
  const sebPage = await seb.newPage()
  await sebPage.goto(new URL(startUrl!).pathname + new URL(startUrl!).search)
  await expect(sebPage.getByText(E2E_EXAM_MARKER)).toBeVisible({ timeout: 60_000 })
  expect(new URL(sebPage.url()).searchParams.has('seb_token')).toBe(false)
  await expect(sebPage.locator('.no-sidebar')).toHaveCount(1)
  await expect(sebPage.getByRole('link', { name: 'Canvas' })).toHaveCount(0)

  // The token is one-time: replaying the startURL must not log in again.
  const replay = await browser.newContext({ baseURL, userAgent: SEB_UA, storageState: { cookies: [], origins: [] } })
  const replayPage = await replay.newPage()
  await replayPage.goto(new URL(startUrl!).pathname + new URL(startUrl!).search)
  await expect(replayPage.getByText(E2E_EXAM_MARKER)).toHaveCount(0)
  await replay.close()

  // 5. Hand in → submission recorded, session ended.
  await sebPage.getByRole('button', { name: 'Hand in' }).first().click()
  const handIn = sebPage.waitForResponse((r) => r.url().includes('/hand-in') && r.request().method() === 'POST')
  await sebPage.getByRole('dialog').getByRole('button', { name: 'Hand in' }).click()
  expect((await handIn).status()).toBe(200)
  await sebPage.waitForURL((u) => !u.pathname.startsWith('/exam/'), { timeout: 30_000 })

  // Back in the normal browser the student now sees "Handed in", not the exam.
  await student.goto(E2E_EXAM_PATH)
  await expect(student.getByText(E2E_EXAM_MARKER)).toHaveCount(0)
  await expect(student.getByRole('heading', { name: 'Handed in' })).toBeVisible({ timeout: 30_000 })

  await sebFetch.dispose()
  await seb.close()
  await studentCtx.close()
})
