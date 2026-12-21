// @ts-check
// The page layouts, used the way people use them (review 2026-12-20): not "is the bar 44px tall"
// but "can a person finish the job". For each layout, on the device it is meant for:
//   - Sign-off is one tap or click from Home;
//   - the top task can be marked done from Home and the mark taken back (floor);
//   - the rail works from the keyboard (desk layouts);
//   - an axe audit of the layout's own parts finds nothing serious.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { seedOrg, login, dismissModulePicker } = require('../seed');

const BASE = 'http://127.0.0.1:8091';
const PW = 'LayoutJourneyPassword1234';

async function api(method, p, body, token) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not json */ }
  return { status: r.status, json };
}

/** @type {{username: string}} */
let user;
test.describe.configure({ mode: 'serial', timeout: 60_000 });   // each test signs in; CI is about twice as slow as a laptop

test.beforeAll(async () => {
  const admin = seedOrg();
  const adminToken = (await api('POST', '/auth/login', { email: admin.username, password: admin.password })).json.access_token;
  await api('POST', '/workbook/departments/sync', null, adminToken);
  await api('POST', '/registers/sections/sync', null, adminToken);
  const depts = {};
  for (const d of (await api('GET', '/workbook/departments', null, adminToken)).json) depts[d.code] = d.department_id;
  const u = await api('POST', '/auth/users', { username: `layout_qc_${Date.now() % 100000}`, full_name: 'Layout QC', role: 'QC_MGR', department_id: depts.qc }, adminToken);
  const first = await api('POST', '/auth/login', { email: u.json.user.username, password: u.json.otp });
  await api('POST', '/auth/change-password', { new_password: PW }, first.json.access_token);
  const tok = (await api('POST', '/auth/login', { email: u.json.user.username, password: PW })).json.access_token;
  const late = await api('POST', '/tasks', { title: 'Layout journey late task', due_date: '2026-01-05', status: 'ongoing', department_id: depts.qc }, tok);
  expect(late.status).toBe(201);
  // a task that is finished in the registers: "Do this next" should open them
  const reg = await api('POST', '/tasks', { title: 'Layout journey register task', due_date: '2026-01-04', status: 'ongoing',
    department_id: depts.qc, attributes: { step: 'registers' } }, tok);
  expect(reg.status).toBe(201);
  user = { username: u.json.user.username };
});

const LAYOUTS = [
  { layout: 'floor', theme: 'greenhouse', w: 390, h: 844 },
  { layout: 'bridge', theme: 'massweed-dark', w: 1360, h: 900 },
  { layout: 'page', theme: 'almanac', w: 1360, h: 900 },
];

for (const L of LAYOUTS) {
  test(`${L.layout}: Home to Sign-off in one step, and the layout's parts pass an axe audit`, async ({ page }) => {
    await page.setViewportSize({ width: L.w, height: L.h });
    // pin the layout on this "device", as a shared tablet would be
    await page.addInitScript((v) => { try { localStorage.setItem('gf_layout', v); } catch (e) { /* private mode */ } }, L.layout);
    await login(page, user.username, PW);
    await dismissModulePicker(page);
    await page.evaluate((t) => { window['GF'].setTheme(t, { silent: true }); window['GF'].setView('myday'); }, L.theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.layout)).toBe(L.layout);

    // one step: the bar on a phone, the rail on a desk
    const target = L.w <= 760 ? page.locator('#gf-places [data-place="signoffs"]') : page.locator('#nav .nav-item[data-nav="signoffs"]');
    await target.click();
    await expect.poll(() => page.evaluate(() => window['GF'].state.view)).toBe('signoffs');
    await page.evaluate(() => window['GF'].setView('myday'));

    const axe = await new AxeBuilder({ page })
      .include(['#gf-places', '#gf-tele', '#gf-dateline', '#md-next', '.md-panels', '#nav'].filter(Boolean))
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
}

test('floor: the late task leads "Do this next"; Mark done, then Undo puts it back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { try { localStorage.setItem('gf_layout', 'floor'); } catch (e) { /* private mode */ } });
  await login(page, user.username, PW);
  await dismissModulePicker(page);
  await page.evaluate(() => { window['GF'].setTheme('greenhouse', { silent: true }); window['GF'].setView('myday'); });
  const card = page.locator('#md-next');
  // the oldest late task is the one finished in the registers: its card opens them
  await expect(card).toContainText('Layout journey register task');
  await expect(card.locator('[data-step="registers"]')).toBeVisible();
  await card.locator('[data-step="registers"]').click();
  await expect.poll(() => page.evaluate(() => window['GF'].state.view)).toBe('registers');
  await page.evaluate(() => window['GF'].setView('myday'));
  // Mark done is still there; after it, the next late task leads
  await card.locator('.md-next__alt').click();
  // completing a task asks for an optional outcome note, as everywhere in the app: skip it
  const skip = page.getByRole('button', { name: /^(Skip|Прескокни)$/ });
  await skip.click();
  await expect(card).toContainText('Layout journey late task');
  await expect(card).toContainText('past its date');
  const status = () => page.evaluate(() => (window['GF'].state.tasks.find((t) => t.title === 'Layout journey late task') || {}).status);
  const before = await status();
  await card.locator('.md-next__go').click();
  await skip.click();
  await expect.poll(status).toBe('done');
  await page.locator('.md-undo', { hasText: 'Layout journey late task' }).locator('button').click();   // each completion has its own Undo
  await expect.poll(status).toBe(before);
  await expect(page.locator('#md-next')).toContainText('Layout journey late task');
});

test('bridge: the rail is a keyboard path with a visible label on every item', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.addInitScript(() => { try { localStorage.setItem('gf_layout', 'bridge'); } catch (e) { /* private mode */ } });
  await login(page, user.username, PW);
  await dismissModulePicker(page);
  await page.evaluate(() => { window['GF'].setTheme('massweed-dark', { silent: true }); window['GF'].setView('myday'); });
  await page.locator('#nav .nav-item[data-nav="myday"]').focus();
  for (const k of ['mywork', 'registers', 'signoffs', 'inbox']) {
    await page.keyboard.press('Tab');
    await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.dataset.nav)).toBe(k);
  }
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window['GF'].state.view)).toBe('inbox');
});

test('floor: a register row is edited in the bottom sheet, and the value is saved', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { try { localStorage.setItem('gf_layout', 'floor'); } catch (e) { /* private mode */ } });
  await login(page, user.username, PW);
  await dismissModulePicker(page);
  await page.evaluate(() => { window['GF'].setTheme('greenhouse', { silent: true }); window['GF'].setView('registers'); });
  const add = page.locator('#registers-view button[onclick*="regAddRow"]').first();
  await expect(add).toBeVisible({ timeout: 15_000 });
  await add.click();
  const sheet = page.locator('#reg-sheet:not([hidden])');
  await expect(sheet).toBeVisible();            // a new row opens straight in the sheet on a phone
  const field = sheet.locator('.reg-sheet__body :is(input[type="text"], textarea):not([disabled])').first();
  const h = await field.evaluate((e) => e.getBoundingClientRect().height);
  expect(h).toBeGreaterThanOrEqual(44);          // a fingertip, not a table cell
  const key = await field.getAttribute('data-reg-k');
  const row = await field.getAttribute('data-reg-row');
  await field.fill('SHEET-OK');
  await sheet.locator('.reg-sheet__head .btn').click();   // Done: leaving the field saves it
  await expect(page.locator('#reg-sheet')).toBeHidden();
  await expect.poll(() => page.evaluate(([r, k]) => { const st = window['GF'].WWF._reg; for (const s of st.data.sections) for (const x of s.rows) if (x.id === r) return x.data[k]; return null; }, [row, key])).toBe('SHEET-OK');
});
