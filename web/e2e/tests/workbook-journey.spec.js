// @ts-check
// The department-workbook features, driven the way people use them, in a real
// browser (docs/CONSOLIDATION-WORKBOOKS-2026-12.md, phases 3–7 and the plan
// calculators). The pytest and jsdom suites prove each piece; this proves the
// pieces are wired together behind real clicks: the registers view, a weekly
// issue becoming a request an executive decides, the decision landing in the
// department's plan, the assistant's "not set up" state, and the cultivation
// plan's fills.
const { test, expect } = require('@playwright/test');
const { seedOrg, login, gotoModule } = require('../seed');

const BASE = 'http://127.0.0.1:8091';
const PW = 'JourneyPassword123456';

/** @type {{username: string, password: string}} */
let admin;
/** @type {string} */
let adminToken;
/** @type {Record<string, string>} */
const depts = {};
/** @type {{username: string}} */
let ceo;

async function api(method, p, body, token) {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not json */ }
  return { status: r.status, json };
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  admin = seedOrg();
  adminToken = (await api('POST', '/auth/login', { email: admin.username, password: admin.password })).json.access_token;
  await api('POST', '/workbook/departments/sync', null, adminToken);
  await api('POST', '/registers/sections/sync', null, adminToken);
  for (const d of (await api('GET', '/workbook/departments', null, adminToken)).json) depts[d.code] = d.department_id;
  const u = await api('POST', '/auth/users', { username: `journey_ceo_${Date.now() % 100000}`, full_name: 'Journey CEO', role: 'CEO', department_id: null }, adminToken);
  const first = await api('POST', '/auth/login', { email: u.json.user.username, password: u.json.otp });
  await api('POST', '/auth/change-password', { new_password: PW }, first.json.access_token);
  ceo = { username: u.json.user.username };
});

const openRegisters = async (page) => {
  await page.locator('#nav .nav-item[data-nav="registers"]').click();
  await expect(page.locator('#registers-view')).toBeVisible({ timeout: 10_000 });
};
const pickDept = async (page, code) => {
  await page.locator('#registers-view select').first().selectOption(depts[code]);
  await page.waitForTimeout(700);
};
const lastToast = (page) => page.locator('#toasts .toast').last();

test('registers: add an issue, it is numbered by the system, edit it, it survives a reload', async ({ page }) => {
  await login(page, admin.username, admin.password);
  await openRegisters(page);
  await pickDept(page, 'qc');

  const issues = page.locator('.reg-sec', { has: page.locator('b', { hasText: /^Issues/ }) });
  await expect(issues).toBeVisible();
  await issues.getByRole('button', { name: /Add row/ }).click();
  const field = issues.locator('textarea[data-reg-k="issue"]').first();
  await expect(field).toBeVisible({ timeout: 10_000 });
  await field.fill('HPLC column worn — journey test');
  await field.blur();                                        // change event saves the cell
  await page.waitForTimeout(600);
  await expect(issues.locator('td', { hasText: /^И-1$/ })).toBeVisible();   // the system gave the number

  await page.reload();
  await page.evaluate(() => window['GF'].pickModule && window['GF'].pickModule('tasks')).catch(() => {});
  await openRegisters(page);
  await pickDept(page, 'qc');
  await expect(page.locator('textarea[data-reg-k="issue"]').first()).toHaveValue('HPLC column worn — journey test');
});

test('the CEO sees that issue as a request, decides it, and it lands in the department plan', async ({ page }) => {
  await login(page, ceo.username, PW);
  await gotoModule(page, 'analytics');
  await page.locator('#nav .nav-item[data-nav="decisions"]').click();
  await expect(page.getByText('HPLC column worn', { exact: false }).first()).toBeVisible({ timeout: 10_000 });
  await page.locator('[id^="dec-sel-"]').first().selectOption('approved');
  await page.locator('[id^="dec-note-"]').first().fill('Order in January');
  await page.getByRole('button', { name: 'Decide' }).first().click();
  await expect(lastToast(page)).toContainText(/Decided/, { timeout: 10_000 });

  // the decision is in the department's plan, ready for its answer
  const year = await page.evaluate(() => window['GF'].facilityToday().slice(0, 4));
  const dirs = await page.evaluate((y) => window['GF'].API._req('GET', `/executive/directions?year=${y}`), year);
  expect(dirs.some((d) => /HPLC column worn/.test(d.direction || ''))).toBeTruthy();

  // and a directive to all departments can be given from the same screen
  await page.locator('#dir-title').fill('Close every open CAPA before the audit');
  await page.locator('button[onclick*="decAddDirective"]').click();
  await expect(lastToast(page)).toContainText(/Directive given/, { timeout: 10_000 });
});

test('the assistant says plainly when it is not set up, and changes nothing', async ({ page }) => {
  await login(page, admin.username, admin.password);
  await openRegisters(page);
  await pickDept(page, 'qc');
  await page.getByRole('button', { name: /Propose changes/ }).click();
  await page.locator('#ra-text').fill('close issue И-1, it was fixed on Monday');
  await page.locator('button[onclick*="raAsk"]').click();
  await expect(lastToast(page)).toContainText(/not set up/i, { timeout: 15_000 });
  // nothing was applied: the issue is still open
  await expect(page.locator('textarea[data-reg-k="issue"]').first()).toHaveValue('HPLC column worn — journey test');
});

test('cultivation plan: rooms come from the premises layout; building without data says what is missing', async ({ page }) => {
  await login(page, admin.username, admin.password);
  await openRegisters(page);
  await pickDept(page, 'cultivation');
  await page.getByRole('button', { name: /Cultivation plan/ }).click();
  await page.waitForTimeout(800);

  await page.getByRole('button', { name: /Add the rooms from the premises layout/ }).click();
  await expect(lastToast(page)).toContainText(/rooms from the layout/i, { timeout: 10_000 });
  await expect(page.locator('input[data-reg-k="name"]').first()).toBeVisible({ timeout: 10_000 });

  page.once('dialog', (d) => d.accept());                                       // the "calculate again?" confirm
  await page.getByRole('button', { name: /Build the annual plan/ }).click();
  await expect(lastToast(page)).toContainText(/Data missing for the plan/i, { timeout: 10_000 });
  // the calculated sections are there, empty rather than broken
  await expect(page.getByText(/No capacity exceeded|Enter the rules, rooms and strains/).first()).toBeVisible();
});

test('My Day: a department manager sees the week as steps and is led to the registers; linked sections refresh on opening', async ({ page }) => {
  // Stage 3 of docs/IMPROVEMENT-PLAN-2026-12.md. A QC manager with one overdue task and no report yet.
  const u = await api('POST', '/auth/users', { username: `journey_qc_${Date.now() % 100000}`, full_name: 'Journey QC', role: 'QC_MGR', department_id: depts.qc }, adminToken);
  const first = await api('POST', '/auth/login', { email: u.json.user.username, password: u.json.otp });
  await api('POST', '/auth/change-password', { new_password: PW }, first.json.access_token);
  const tok = (await api('POST', '/auth/login', { email: u.json.user.username, password: PW })).json.access_token;
  const late = await api('POST', '/tasks', { title: 'Journey overdue task', due_date: '2026-01-05', status: 'ongoing', department_id: depts.qc }, tok);
  expect(late.status).toBe(201);
  const week = await api('GET', '/me/week', null, tok);
  expect(week.status).toBe(200);
  expect(week.json.tasks.overdue).toBe(1);

  await login(page, u.json.user.username, PW);
  await page.locator('#nav .nav-item[data-nav="myday"]').click();
  const panel = page.locator('#md-week');
  await expect(panel).toBeVisible({ timeout: 10_000 });
  // what needs the person is a tile above the panel; the report is four numbered steps
  await expect(page.locator('#md-tiles [data-mw="mywork"]').first()).toContainText('1');
  await expect(panel.locator('.gf-step')).toHaveCount(4);
  // the first step leads to the registers, where the linked sections are named and refreshed without a click
  const filled = page.waitForResponse(r => r.url().includes('/fill/system') && r.request().method() === 'POST');
  await panel.locator('[data-mw-act="registers"]').click();
  await expect(page.locator('#registers-view')).toBeVisible({ timeout: 10_000 });
  expect((await filled).status()).toBe(200);
  await expect(page.locator('#registers-view [data-reg-link="dev"]')).toBeVisible();
  // the section bar jumps to a section
  await page.locator('.gf-secbar [data-sec="dev"]').click();
  await expect(page.locator('#reg-sec-dev')).toBeInViewport();
});
