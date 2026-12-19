// @ts-check
// Blaze, the department workbooks' flame button, in GrowFlow (gf/blaze.js):
// its standard place is the left rail, just below the menu items, in the
// rail's empty fill; a tap opens the assistant; dragged out it floats and is
// remembered; dragged back onto the rail it docks again.
const { test, expect } = require('@playwright/test');
const { seedOrg, login, dismissModulePicker } = require('../seed');

/** @type {{username: string, password: string}} */
let creds;

test.beforeAll(() => {
  creds = seedOrg();
});

// Skipped 2026-12-19: no design system shows the mascot any more (owner: no decorative effects on work
// screens; the old Mass Weed HUD it lived in was replaced). The assistant itself is covered by the next test.
test.skip('Blaze sits in the rail below the menu, opens the assistant, floats and docks back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });   // a desktop rail with empty fill below the menu
  await login(page, creds.username, creds.password);
  // Blaze belongs to the Mass Weed system; Almanac and Greenhouse keep the work screens free
  // of decoration and open the assistant from the top bar (the next test).
  await page.evaluate(() => /** @type {any} */ (window).GF.setTheme('mass-weed', { silent: true }));
  const fab = page.locator('#blaze-fab');

  await test.step('docked in the rail, directly below the last menu item', async () => {
    await expect(fab).toBeVisible();
    await expect(page.locator('#sidebar #blaze-dock #blaze-fab')).toHaveCount(1);
    await expect(fab.locator('img')).toHaveJSProperty('complete', true);
    expect(await fab.locator('img').evaluate((i) => /** @type {HTMLImageElement} */ (i).naturalWidth)).toBeGreaterThan(0);
    const geo = await page.evaluate(() => {
      const items = [...document.querySelectorAll('#sidebar #nav .nav-item, #sidebar #dept-list > *')]
        .filter((e) => e.getBoundingClientRect().height > 0);
      const last = items[items.length - 1].getBoundingClientRect();
      const f = document.getElementById('blaze-fab').getBoundingClientRect();
      const card = document.getElementById('user-card').getBoundingClientRect();
      const side = document.getElementById('sidebar').getBoundingClientRect();
      return { lastBottom: last.bottom, fabTop: f.top, fabBottom: f.bottom, cardTop: card.top,
               fabCx: f.left + f.width / 2, sideCx: side.left + side.width / 2 };
    });
    expect(geo.fabTop).toBeGreaterThanOrEqual(geo.lastBottom);        // below the menu items …
    expect(geo.fabTop - geo.lastBottom).toBeLessThan(40);             // … just below them
    expect(geo.fabBottom).toBeLessThanOrEqual(geo.cardTop);           // in the fill, above the user card
    expect(Math.abs(geo.fabCx - geo.sideCx)).toBeLessThan(4);         // centred in the rail
    await page.locator('#sidebar').screenshot({ path: test.info().outputPath('blaze-rail.png') });
  });

  await test.step('a tap opens the assistant', async () => {
    await fab.click();
    await expect(page.locator('#assistant-drawer')).toHaveClass(/open/);
    await page.locator('#assistant-overlay').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#assistant-drawer')).not.toHaveClass(/open/);
    // opening the assistant must not scroll the page (the closed drawer stays out of the flow)
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  /** drag the flame from where it is to (x, y) */
  async function drag(x, y) {
    const b = await page.locator('#blaze-fab').boundingBox();
    if (!b) throw new Error('no box');
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.up();
  }

  await test.step('dragged out it floats where dropped; dragged back onto the rail it docks', async () => {
    await drag(700, 400);
    await expect(fab).toHaveClass(/floating/);
    await expect(page.locator('#assistant-drawer')).not.toHaveClass(/open/);   // a drag is not a tap
    const side = await page.locator('#sidebar').boundingBox();
    if (!side) throw new Error('no box');
    await drag(side.x + side.width / 2, side.y + side.height - 150);
    await expect(page.locator('#sidebar #blaze-dock #blaze-fab')).toHaveCount(1);
    await expect(fab).not.toHaveClass(/floating/);
  });

  await test.step('the floating place is remembered across a reload; Shift+Home docks it', async () => {
    await drag(700, 400);
    await expect(fab).toHaveClass(/floating/);
    await page.reload();
    await dismissModulePicker(page);
    await expect(page.locator('#blaze-fab')).toBeVisible();
    await expect(page.locator('#blaze-fab')).toHaveClass(/floating/);
    await page.locator('#blaze-fab').focus();
    await page.keyboard.press('Shift+Home');
    await expect(page.locator('#sidebar #blaze-dock #blaze-fab')).toHaveCount(1);
  });
});

test('the default system (Almanac) shows no mascot, and the assistant opens from the top bar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, creds.username, creds.password);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'almanac');
  await expect(page.locator('#blaze-fab')).toBeHidden();
  // the rail and the buttons are in sentence case
  expect(await page.locator('#nav .nav-item').first().evaluate((e) => getComputedStyle(e).textTransform)).toBe('none');
  expect(await page.locator('#newtask-btn').evaluate((e) => getComputedStyle(e).textTransform)).toBe('none');
  await page.locator('#assistant-btn').click();
  await expect(page.locator('#assistant-drawer')).toHaveClass(/open/);
});
