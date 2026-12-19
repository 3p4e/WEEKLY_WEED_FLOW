// Seeds a fresh org + ADMIN account for one spec file by shelling out to the
// same Python bootstrap the pytest suite uses (backend/scripts/seed_e2e_org.py)
// — the app has no self-signup, so e2e tests need a real account to log in
// as before they can drive anything else.
const { execFileSync } = require('child_process');
const path = require('path');
const { expect } = require('@playwright/test');

function seedOrg() {
  const backendDir = path.join(__dirname, '..', '..', 'backend');
  const env = {
    ...process.env,
    // Two databases in the v2 split (identity vs work) — defaults must match
    // backend/scripts/run_e2e_backend.sh.
    USERS_ADMIN_DATABASE_URL: process.env.USERS_ADMIN_DATABASE_URL || 'postgresql://app_admin:testpw_admin@localhost:5432/wwf_users_test',
    TASKS_ADMIN_DATABASE_URL: process.env.TASKS_ADMIN_DATABASE_URL || 'postgresql://app_admin:testpw_admin@localhost:5432/wwf_tasks_test',
  };
  const out = execFileSync(
    path.join(backendDir, '.venv', 'bin', 'python'),
    [path.join(backendDir, 'scripts', 'seed_e2e_org.py')],
    { env, encoding: 'utf-8' },
  );
  return JSON.parse(out.trim().split('\n').pop());
}

// Reveal the splash's sign-in card. The stage's CLICK handler is bound
// asynchronously (the 3D-leaf mount fetches an OBJ / initializes WebGL before
// wiring onEnter), so a too-early tap can land on a stage with no handler and
// the card never reveals — the old inline boilerplate raced this and could
// hang on slow/first-load environments. The stage's KEYDOWN (Enter/Space)
// handler IS bound synchronously in buildEntry, so fall back to pressing
// Enter until the card is actually visible.
async function revealLoginCard(page) {
  // Hermetic e2e: the app's ONLY external origin is Google Fonts (decorative
  // @import in app.css). In sandboxed/offline environments that fetch can
  // stall for tens of seconds and hold the page 'load' event hostage — which
  // goto() and every post-logout reload wait on. Abort it deterministically;
  // the route persists across reloads for this page.
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, (r) => r.abort());
  await page.goto('/');
  const stage = page.locator('#gf-leaf-stage');
  const user = page.locator('#wwf-u');
  await stage.click();
  for (let i = 0; i < 20 && !(await user.isVisible()); i++) {
    await stage.press('Enter').catch(() => {});
    await page.waitForTimeout(400);
  }
  await expect(user).toBeVisible({ timeout: 5_000 });
}

// Shared happy-path login: splash → sign-in card → app shell. Every spec that
// signs in normally uses this; forced-password-change keeps its own inline
// flow AFTER the reveal because it asserts the intermediate change-password
// screen instead of the shell.
async function login(page, username, password) {
  await revealLoginCard(page);
  await page.locator('#wwf-u').fill(username);
  await page.locator('#wwf-p').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#wwf-login')).toBeHidden({ timeout: 15_000 });
  await dismissModulePicker(page);
}

// The role-based module switcher pops a MANDATORY module picker once on every
// login (an undismissable overlay — no close button, Escape suppressed — until
// a module is chosen). It opens after loadAndRender() finishes, i.e. slightly
// after the login card hides, so wait for it, then land on the default 'tasks'
// module so the app is interactive. Specs that need another module call
// gotoModule() afterwards. Tolerant of its absence (older build / already
// dismissed) so it can't wedge the shared helper.
async function dismissModulePicker(page) {
  const picker = page.locator('#gf-module-modal.overlay.open');
  try {
    await picker.waitFor({ state: 'visible', timeout: 10_000 });
  } catch (e) {
    return;
  }
  await page.evaluate(() => window['GF'].pickModule('tasks'));
  await expect(picker).toBeHidden({ timeout: 5_000 });
}

// Switch the active functional module the way the header module button does,
// so a spec can reach a view that lives outside the default 'tasks' module
// (its sidebar nav item only renders while its module is active). setModule
// resets to the module's default view and re-renders synchronously.
async function gotoModule(page, moduleId) {
  await page.evaluate((m) => window['GF'].setModule(m), moduleId);
  await page.waitForTimeout(150);
}

/* Pick a date through the app's date control (gf/datepicker.js).
 *
 * Date fields are no longer native <input type="date"> — the visible control
 * is a button and the value lives in a hidden input, because the calendar has
 * to open on the FACILITY's today rather than the browser's. So a spec cannot
 * .fill() them, and should not: driving the real control is what proves a
 * person can actually enter the date.
 *
 * Navigates months if the target is not in the month the picker opened on
 * (the picker opens on today, and a target a few days out can be in the next
 * month), then clicks the day.
 */
async function pickDate(scope, id, iso) {
  const page = scope.page ? scope.page() : scope;
  await scope.locator(`#${id}-btn`).click();
  const modal = page.locator('#gf-datepicker');
  await modal.waitFor({ state: 'visible' });
  const cell = modal.locator(`.dp-cell[data-v="${iso}"]`);
  // At most a year of stepping; the targets these specs use are days away.
  for (let i = 0; i < 13 && !(await cell.count()); i++) {
    const [y, m] = iso.split('-').map(Number);
    const shown = await modal.locator('.dp-sel').first().inputValue();
    const shownY = Number(await modal.locator('.dp-sel').nth(1).inputValue());
    const forward = (y > shownY) || (y === shownY && (m - 1) > Number(shown));
    await modal.locator('.dp-nav').nth(forward ? 1 : 0).click();
  }
  await cell.click();
  await modal.waitFor({ state: 'hidden' });
}

module.exports = { seedOrg, login, revealLoginCard, dismissModulePicker, gotoModule, pickDate };
