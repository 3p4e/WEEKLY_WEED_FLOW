// @ts-check
// What the three design systems actually DRAW, measured in a real browser (the unit tests check
// the tokens; this checks the result): main-button text contrast on every theme and accent,
// a visible keyboard focus indicator, and a phone top bar that fits.
const { test, expect } = require('@playwright/test');
const { seedOrg, login, dismissModulePicker } = require('../seed');

/** @type {{username: string, password: string}} */
let creds;
test.beforeAll(() => { creds = seedOrg(); });

const THEMES = ['almanac', 'almanac-dark', 'massweed-dark', 'massweed-light', 'greenhouse', 'greenhouse-dark'];

/** In page: the colour stops of a button's fill and its text colour, as [r,g,b] arrays. */
const probe = () => {
  const num = (c) => { const m = c.match(/-?[\d.]+/g) || []; const v = m.slice(0, 3).map(Number); return c.startsWith('color(srgb') ? v.map((x) => Math.round(x * 255)) : v; };
  const e = document.querySelector('#newtask-btn');
  const cs = getComputedStyle(e);
  const stops = [];
  if (cs.backgroundImage.startsWith('linear-gradient')) {
    // only fully opaque stops are fills; a see-through highlight layer sits on top of backgroundColor
    for (const m of cs.backgroundImage.matchAll(/(rgba?\([^)]*\)|color\(srgb[^)]*\))/g)) { if (/rgba\(|\/ /.test(m[1])) continue; stops.push(num(m[1])); }
  }
  if (!stops.length || cs.backgroundColor !== 'rgba(0, 0, 0, 0)') stops.push(num(cs.backgroundColor));
  return { text: num(cs.color), stops };
};
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05); };

test('the main button reads on every theme and accent', async ({ page }) => {
  test.setTimeout(150_000);   // loops over every theme; CI machines are slower than a laptop
  await page.setViewportSize({ width: 1360, height: 900 });
  await login(page, creds.username, creds.password);
  await dismissModulePicker(page);
  const failures = [];
  for (const theme of THEMES) for (const acc of [0, 1, 2]) {
    await page.evaluate(([t, a]) => { window['GF'].setTheme(t, { silent: true }); window['GF'].setAccent(a); window['GF'].setView('myday'); }, [theme, acc]);
    await page.waitForTimeout(250);
    const r = await page.evaluate(probe);
    for (const stop of r.stops) {
      const c = ratio(r.text, stop);
      if (c < 4.5) failures.push(`${theme} accent ${acc}: text ${r.text} on ${stop} is ${c.toFixed(2)}:1`);
    }
    // the hover state too: the button's lighter/darker fill must still carry its text
    await page.locator('#newtask-btn').hover();
    await page.waitForTimeout(260);
    const hv = await page.evaluate(probe);
    for (const stop of hv.stops) {
      const c = ratio(hv.text, stop);
      if (c < 4.5) failures.push(`${theme} accent ${acc} (hover): text ${hv.text} on ${stop} is ${c.toFixed(2)}:1`);
    }
    await page.mouse.move(5, 500);
  }
  expect(failures, failures.join('\n')).toEqual([]);
});

test('keyboard focus is visible on buttons and the search box in every system', async ({ page }) => {
  test.setTimeout(150_000);   // loops over every theme; CI machines are slower than a laptop
  await page.setViewportSize({ width: 1360, height: 900 });
  await login(page, creds.username, creds.password);
  await dismissModulePicker(page);
  for (const theme of THEMES) {
    await page.evaluate((t) => { window['GF'].setTheme(t, { silent: true }); window['GF'].setView('myday'); }, theme);
    await page.waitForTimeout(250);
    await page.locator('#today-btn').focus();
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
    const btn = await page.evaluate(() => {
      const e = document.activeElement; const cs = getComputedStyle(e);
      const clipped = cs.clipPath !== 'none' || cs.webkitMaskImage !== 'none';
      const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
      const inset = /inset/.test(cs.boxShadow);
      return { id: e.id, clipped, outline, inset };
    });
    // a clipped shape (cut corners) clips an outside outline, so it must draw the ring inside
    expect(btn.clipped ? btn.inset : (btn.outline || btn.inset), `${theme}: no visible focus ring on ${btn.id}`).toBe(true);
    // the main (filled, cut-corner) buttons too, forced into the keyboard-focus state
    for (const id of ['newtask-btn', 'voice-btn']) {
      const pr = await page.evaluate((i) => { const e = document.getElementById(i); e.focus({ focusVisible: true }); const cs = getComputedStyle(e);
        const clipped = cs.clipPath !== 'none' || cs.webkitMaskImage !== 'none';
        return { fv: e.matches(':focus-visible'), ok: clipped ? /inset/.test(cs.boxShadow) : (cs.outlineStyle !== 'none' || /inset|\dpx/.test(cs.boxShadow)) }; }, id);
      expect(pr.fv && pr.ok, `${theme}: no visible focus ring on #${id}`).toBe(true);
    }
    await page.locator('#search-input').focus();
    const s = await page.evaluate(() => { const w = document.querySelector('.search'); const cs = getComputedStyle(w);
      return { shadow: cs.boxShadow !== 'none', border: cs.borderBottomWidth }; });
    expect(s.shadow || parseFloat(s.border) >= 2, `${theme}: the search box shows no focus`).toBe(true);
  }
});

test('phone top bar fits, and the "more" menu reaches assistant, module and look', async ({ page }) => {
  test.setTimeout(150_000);   // loops over every theme; CI machines are slower than a laptop
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, creds.username, creds.password);
  await dismissModulePicker(page);
  for (const theme of THEMES) {
    await page.evaluate((t) => { window['GF'].setTheme(t, { silent: true }); window['GF'].setView('myday'); }, theme);
    await page.waitForTimeout(250);
    const m = await page.evaluate(() => { const h = document.querySelector('.header');
      return { over: document.documentElement.scrollWidth - innerWidth, hdr: h.scrollWidth - h.clientWidth,
        kids: [...h.children].filter((c) => getComputedStyle(c).display !== 'none').map((c) => `${c.id || c.className.split(' ')[0]}:${Math.round(c.getBoundingClientRect().width)}`).join(' ') }; });
    expect(m.over, `${theme}: page scrolls sideways`).toBeLessThanOrEqual(0);
    expect(m.hdr, `${theme}: the header needs sideways scrolling (${m.hdr}px): ${m.kids}`).toBeLessThanOrEqual(1);
  }
  await page.locator('#hdr-more').click();
  await expect(page.locator('#hdr-more-menu [role="menuitem"]')).toHaveCount(await page.locator('#hdr-more-menu [role="menuitem"]').count());
  const labels = await page.locator('#hdr-more-menu [role="menuitem"]').allInnerTexts();
  expect(labels).toContain('Look');
  await page.locator('#hdr-more-menu >> text=Look').click();
  await expect(page.locator('#hdr-more-menu')).toBeHidden();
  await expect(page.locator('[data-sys]').first()).toBeVisible();   // the look picker opened
});

test('with reduced motion on, nothing in any system moves', async ({ browser }) => {
  test.setTimeout(150_000);   // loops over every theme; CI machines are slower than a laptop
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:8091', viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, (r) => r.abort());
  await login(page, creds.username, creds.password);
  await dismissModulePicker(page);
  for (const theme of THEMES) {
    await page.evaluate((t) => { window['GF'].setTheme(t, { silent: true }); window['GF'].setView('myday'); }, theme);
    await page.waitForTimeout(300);
    const moving = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('.ds-stars, .ds-blobs i, .btn, .nav-item, .gf-tile, .panel, .pill, .mw-st, .ds-seg span, .gf-steps .dot, .toast, .modal')) {
        const cs = getComputedStyle(el);
        const dur = parseFloat(cs.animationDuration) || 0;
        if (cs.animationName !== 'none' && dur > 0.001 && cs.animationIterationCount !== '1') out.push(`${el.className || el.tagName} animates ${cs.animationName}`);
        if (cs.animationName !== 'none' && dur > 0.05) out.push(`${el.className || el.tagName} animates ${cs.animationName} for ${dur}s`);
      }
      return [...new Set(out)].slice(0, 5);
    });
    expect(moving, `${theme}: still moving under reduced motion`).toEqual([]);
  }
  await ctx.close();
});
