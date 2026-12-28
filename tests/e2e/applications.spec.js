import {
  createAdminFixture,
  cleanupDashboardFixture,
  runDashboardCycle,
} from '../fixtures/dashboard.js';
import { test, expect } from '@playwright/test';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';

let server;
let dashboardFixture;
async function start(page, subject = 'user_raven_browser') {
  server = fork('tests/fixtures/api.js', [subject]);
  const [token] = await once(server, 'message');
  await page.goto('/apps');
  await page.evaluate((value) => Reflect.set(window, 'fixtureToken', value), token);
  await page.getByRole('button', { name: 'Sign in as test owner' }).click();
}
async function stop() {
  if (server?.connected) {
    server.disconnect();
    await once(server, 'exit');
  }
}
test.afterEach(async () => {
  await stop();
  if (dashboardFixture) await cleanupDashboardFixture(dashboardFixture);
  dashboardFixture = undefined;
});
test('authenticate, register, save preferences and reopen after an API restart', async ({
  page,
}, info) => {
  const name = 'checkout-' + randomUUID();
  await start(page);
  await page.getByRole('link', { name: 'New application' }).click();
  await page.getByLabel('Service name').fill(name);
  await page.getByRole('radio', { name: 'staging' }).check();
  await page.screenshot({ path: info.outputPath('create.png') });
  await page.getByRole('button', { name: 'Create application' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  const url = page.url();
  await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
  const preference = page.getByRole('switch', { name: 'AI analysis' });
  await expect(preference).not.toBeChecked();
  await preference.click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Preferences saved')).toBeVisible();
  await stop();
  await page.setViewportSize({ width: 375, height: 800 });
  await start(page);
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByText('Opted in')).toBeVisible();
  await expect(page.getByText('Off', { exact: true })).toBeVisible();
  await expect(page.getByText('staging', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: info.outputPath('mobile.png'), fullPage: true });
});

test('validate, save, reopen, edit and archive a monitor draft', async ({ page }, info) => {
  const name = 'service-' + randomUUID();
  const url = 'https://api.example.com/health';
  await start(page);
  await page.getByRole('link', { name: 'New application' }).click();
  await page.getByLabel('Service name').fill(name);
  await page.getByRole('button', { name: 'Create application' }).click();
  await page.getByRole('button', { name: 'New monitor' }).click();
  const save = page.getByRole('button', { name: 'Save draft' });
  await page.getByLabel('Endpoint URL').fill('http://localhost');
  await save.click();
  await expect(page.getByRole('alert')).toContainText('public HTTP');
  await page.getByLabel('Endpoint URL').fill(url);
  await page.getByLabel('Check interval').selectOption('600');
  await page.getByLabel('Check a JSON field').check();
  await page.getByLabel('Field path').fill('db.ready');
  await page.getByLabel('Equals').selectOption('false');
  await page.getByText('Test with sample JSON').click();
  const sample = page.getByLabel('Sample response body');
  await sample.fill('{"db":{"ready":"false"}}');
  await page.getByRole('button', { name: 'Test field' }).click();
  await expect(page.getByText('The field has a different value or type.')).toBeVisible();
  await sample.fill('{"db":{"ready":false},"sampleOnly":true}');
  await page.getByRole('button', { name: 'Test field' }).click();
  await expect(page.getByText('The field matches.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('editor.png'), fullPage: true });
  const posted = page.waitForRequest(
    (req) => req.method() === 'POST' && req.url().endsWith('/monitors'),
  );
  await save.click();
  expect((await posted).postData()).not.toContain('sampleOnly');
  await expect(page.getByText('db.ready = false')).toBeVisible();
  await stop();
  await page.setViewportSize({ width: 375, height: 800 });
  await start(page);
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByText(url)).toBeVisible();
  await expect(page.getByText('db.ready = false')).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Equals')).toHaveValue('false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByLabel('Check a JSON field').uncheck();
  await page.getByLabel('Expected status').fill('204');
  await save.click();
  await expect(page.getByText('GET · Every 10 minutes · HTTP 204')).toBeVisible();
  await expect(page.getByText('db.ready = false')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('draft-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Archive ' + url }).click();
  await page.getByRole('button', { name: 'Confirm archive' }).click();
  await expect(page.getByText('No monitors yet')).toBeVisible();
});

test('verify, monitor a failure and recovery on the dashboard, then delete the application', async ({
  page,
}, info) => {
  const name = 'temp-' + randomUUID();
  dashboardFixture = name;
  await start(page);
  await page.getByRole('link', { name: 'New application' }).click();
  await page.getByLabel('Service name').fill(name);
  await page.getByRole('button', { name: 'Create application' }).click();
  await page.getByRole('button', { name: 'New monitor' }).click();
  const overview = page.url();
  await page.getByLabel('Check interval').selectOption('300');
  await page.getByLabel('Endpoint URL').fill('https://browser.example.com/health');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('button', { name: 'Verify host' }).click();
  await page.getByRole('button', { name: 'Create DNS challenge' }).click();
  const value = await page
    .locator('code')
    .filter({ hasText: /^raven-/ })
    .innerText();
  const published = once(server, 'message');
  server.send(value);
  await published;
  await page.getByRole('button', { name: 'Verify now' }).click();
  await page.getByRole('button', { name: 'Run check' }).click();
  await expect(page.getByText('PASS', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByText(/Next check/)).toBeVisible();
  await page.getByRole('button', { name: 'History' }).click();
  await expect(page.getByText(/No scheduled checks yet/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('check.png'), fullPage: true });
  await page.getByRole('link', { name: 'View dashboard' }).click();
  await expect(page.getByText('No completed HTTP responses.')).toBeVisible();
  await runDashboardCycle(overview.split('/').at(-1));
  await page.getByRole('button', { name: '1h', exact: true }).click();
  await expect(page.getByRole('table', { name: 'All monitors' })).toContainText('75.00%');
  await expect(page.getByRole('table', { name: 'Incident history' })).toContainText('Resolved');
  await page.getByLabel('All retained incidents').check();
  await page.getByLabel('Filter incidents').selectOption('OPEN');
  await expect(page.getByText('No matching incidents.')).toBeVisible();
  await page.getByLabel('Filter incidents').selectOption('RESOLVED');
  await expect(page.getByRole('table', { name: 'Incident history' })).toContainText('Resolved');
  await expect(page.locator('.recharts-wrapper')).toHaveCount(4);
  await expect(page.locator('.recharts-line-curve').first()).toBeVisible();
  await page.getByLabel('Filter checks').selectOption('FAIL');
  const checks = page.getByRole('table', { name: 'Scheduled checks' });
  await expect(checks.getByRole('row')).toHaveCount(3);
  await expect(checks.getByText('503')).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('dashboard.png'), fullPage: true });
  await page.getByText('View chart data').click();
  await expect(page.getByRole('table', { name: 'Chart data' }).getByRole('row')).toHaveCount(13);
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: info.outputPath('dashboard-mobile.png'), fullPage: true });
  await page.getByLabel('Monitor', { exact: true }).selectOption('');
  await expect(page.getByRole('heading', { name: 'Monitoring dashboard' })).toBeVisible();
  await page
    .getByRole('table', { name: 'All monitors' })
    .getByRole('link', { name: new RegExp(name) })
    .click();
  await expect(page).toHaveURL(overview);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByText('paused', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByText(/Next check/)).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
  const remove = page.getByRole('button', { name: 'Delete application' });
  await remove.click();
  const confirm = page.getByRole('button', { name: 'Permanently delete' });
  await expect(confirm).toBeDisabled();
  await page.getByLabel(/Type .* to confirm/).fill('other');
  await expect(confirm).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await remove.click();
  await page.getByLabel(/Type .* to confirm/).fill(name);
  await page.screenshot({ path: info.outputPath('delete.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await confirm.click();
  await expect(page).toHaveURL(/\/apps$/);
  await expect(page.getByRole('link', { name: 'New application' })).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(overview);
  await expect(page.getByText(/Application not found/)).toBeVisible();
});

test('admin can page through monitors and check, start and resume without proof', async ({
  page,
}) => {
  const name = 'temp-' + randomUUID();
  const subject = await createAdminFixture(name);
  try {
    await start(page, subject);
    await page.getByRole('link', { name: new RegExp(name) }).click();
    await page.getByRole('button', { name: 'New monitor' }).click();
    const url = 'https://browser.example.com/health';
    await page.getByLabel('Endpoint URL').fill(url);
    await page.getByRole('button', { name: 'Save draft' }).click();
    const row = page.locator('.preference').filter({ hasText: url });
    await expect(row).toBeVisible();
    await page.getByRole('button', { name: 'Older monitors' }).click();
    await expect(row).toHaveCount(0);
    await expect(page.getByText(/browser\.example\.com\/seed\//)).toHaveCount(1);
    await page.getByRole('button', { name: 'Newer monitors' }).click();
    await row.getByRole('button', { name: 'Run check' }).click();
    await expect(row.getByText('PASS', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Activate' }).click();
    await row.getByRole('button', { name: 'Pause' }).click();
    await row.getByRole('button', { name: 'Resume' }).click();
    await expect(row.getByRole('button', { name: 'Pause' })).toBeVisible();
  } finally {
    await cleanupDashboardFixture(name, subject);
  }
});
