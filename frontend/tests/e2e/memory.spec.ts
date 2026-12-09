import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
test('browser extraction, evidence, correction, signals and follow-ups', async ({ page }) => {
  test.setTimeout(process.env.MEMORY_MODEL_E2E ? 180000 : 60000);
  const errors: string[] = [];
  if (process.env.MEMORY_MODEL_E2E) {
    const config = JSON.parse(
      readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'),
    );
    const policy = config.headers[0].headers.find(
      (h: { key: string }) => h.key === 'Content-Security-Policy',
    ).value;
    await page.route('http://127.0.0.1:4173/', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': policy },
      });
    });
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) console.log('Model test:', message.text());
    });
    page.on('requestfailed', (request) =>
      console.log(
        'Model request failed:',
        new URL(request.url()).host,
        request.failure()?.errorText,
      ),
    );
    await page.route('**/assets/analysis.worker-*.js', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        'catch{self.postMessage',
        'catch(e){console.warn(String(e));self.postMessage',
      );
      await route.fulfill({ response, body });
    });
  }
  page.on('pageerror', (error) => errors.push(error.message));
  const at = new Date().toISOString();
  const entry = {
    id: '507f1f77bcf86cd799439011',
    body: 'Slept five hours. Felt drained after lunch. Decided to stop late coffee.',
    occurredAt: at,
    createdAt: at,
    updatedAt: at,
    source: 'manual',
    deleted: false,
  };
  let prefs = {
    enabled: false,
    provider: 'browser',
    embeddings: Boolean(process.env.MEMORY_MODEL_E2E),
    resurfacing: true,
    timezone: 'UTC',
  };
  let claimed = false,
    done = false;
  let rows: any[] = [];
  const follows: any[] = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const path = url.pathname;
    let value: any;
    if (path === '/api/auth/me') value = { id: 'u1', email: 'memory@example.com', createdAt: at };
    else if (path === '/api/entries/tags') value = { tags: [] };
    else if (path === '/api/entries') value = { items: [entry], nextCursor: null };
    else if (path === `/api/memory/sources/${entry.id}`)
      value = { entryId: entry.id, body: entry.body, occurredAt: at };
    else if (path === '/api/memory/status')
      value = {
        available: true,
        preferences: prefs,
        total: 1,
        analyzed: done ? 1 : 0,
        pending: done ? 0 : 1,
        bytes: 1000,
        quotaBytes: 50000000,
        renderAvailable: false,
        familyGate: 'candidate-only',
        engine: 'trace-rules-1',
      };
    else if (path === '/api/memory/preferences') {
      prefs = { ...prefs, ...route.request().postDataJSON() };
      value = prefs;
    } else if (path === '/api/memory/jobs/claim') {
      value = {
        job:
          !claimed && prefs.enabled
            ? {
                id: entry.id,
                token: 'a'.repeat(48),
                input: { body: entry.body, occurredAt: at, revision: 1 },
                embeddings: prefs.embeddings,
                provider: 'browser',
              }
            : null,
      };
      claimed = true;
    } else if (path === '/api/memory/jobs/complete') {
      const result = route.request().postDataJSON().result;
      rows = result.observations.map((o: any, i: number) => ({
        ...o,
        entryId: entry.id,
        revision: 1,
        conceptId: `c${i}`,
        conceptLabel: o.label,
        body: entry.body,
      }));
      done = true;
      value = { accepted: true };
    } else if (path === '/api/memory/observations') value = { items: rows, truncated: false };
    else if (path.startsWith('/api/memory/observations/') && method === 'PATCH') {
      const key = path.split('/').pop();
      Object.assign(
        rows.find((o) => o.key === key),
        route.request().postDataJSON(),
      );
      value = { updated: true };
    } else if (path === '/api/memory/concepts')
      value = {
        items: rows.map((o) => ({
          id: o.conceptId,
          label: o.label,
          kind: o.kind,
          unit: o.unit,
          aliases: [],
          count: 1,
          hidden: false,
          status: 'candidate',
        })),
      };
    else if (path === '/api/memory/reviews')
      value = {
        total: 1,
        analyzed: done ? 1 : 0,
        loggedDays: 1,
        candidates: rows.filter((o) => o.status === 'candidate').length,
        confirmed: rows.filter((o) => o.status === 'confirmed').length,
        truncated: false,
        topics: [],
        days: [
          {
            day: at.slice(0, 10),
            entries: [{ entryId: entry.id, occurredAt: at, body: entry.body }],
          },
        ],
        decisions: [],
      };
    else if (path === '/api/memory/signals')
      value = {
        groups: rows
          .filter((o) => o.status === 'confirmed' && o.kind === 'measurement')
          .map((o) => ({
            id: o.conceptId,
            label: o.conceptLabel,
            kind: o.kind,
            unit: o.unit,
            points: [{ at, value: o.value, entryId: entry.id, evidence: o.evidence }],
          })),
      };
    else if (path === '/api/memory/resurfacing') value = { items: [] };
    else if (path === '/api/memory/follow-ups') {
      if (method === 'POST') {
        const input = route.request().postDataJSON();
        follows.push({
          id: 'f1',
          entryId: entry.id,
          evidence: rows.find((o) => o.key === input.key).evidence,
          dueAt: input.dueAt,
          state: 'active',
        });
        value = { id: 'f1' };
      } else value = { items: follows };
    } else if (path === '/api/memory/jobs/release') value = { released: true };
    else {
      await route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: path } } });
      return;
    }
    await route.fulfill({ json: value });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Personal memory' })).toBeVisible();
  await page.getByRole('switch', { name: /^Personal memory/ }).click();
  await page.waitForFunction(
    () => /1 \/ 1 moments analyzed|The local model could not run/.test(document.body.innerText),
    undefined,
    { timeout: process.env.MEMORY_MODEL_E2E ? 120000 : 15000 },
  );
  await expect(page.getByText('1 / 1 moments analyzed')).toBeVisible({ timeout: 2000 });
  await page.getByRole('button', { name: /^Observations/ }).click();
  await expect(page.getByText('Candidate', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'View source', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Original moment' })).toBeVisible();
  await expect(page.locator('.memory-original')).toHaveText(entry.body);
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  const measurement = page
    .locator('.memory-observation')
    .filter({ has: page.getByRole('heading', { name: /Sleep duration/ }) });
  await measurement.getByRole('button', { name: 'Correct', exact: true }).click();
  await page.getByLabel('Value', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Save correction' }).click();
  await expect(measurement.getByText('Confirmed by you')).toBeVisible();
  await page.getByRole('button', { name: 'Signals', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sleep duration', exact: true })).toBeVisible();
  await page.getByText('View evidence', { exact: true }).click();
  await expect(page.getByText('6 hours', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Observations/ }).click();
  await page.getByRole('button', { name: 'Set follow-up', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm follow-up', exact: true }).click();
  await page.getByRole('button', { name: 'Follow-ups', exact: true }).click();
  await expect(page.getByText('active', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: '/tmp/trace-memory-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '/tmp/trace-memory-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
