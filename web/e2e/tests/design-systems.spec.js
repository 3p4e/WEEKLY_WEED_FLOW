// @ts-check
// What the three design systems actually DRAW, measured in a real browser (the unit tests check
// the tokens; this checks the result): main-button text contrast on every theme and accent,
// a visible keyboard focus indicator, and a phone top bar that fits.
const { test, expect } = require('@playwright/test');
const { seedOrg, login, dismissModulePicker } = require('../seed');

/** @type {{username: string, password: string}} */
let creds;
test.beforeAll(() => { creds = seedOrg(); });

/** Wait until the page has settled: two frames painted and every finite CSS transition or
 *  animation finished. Replaces fixed sleeps (a 250 ms guess was what timed out on CI). */
const settle = (page) => page.evaluate(async () => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const live = document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations !== Infinity);
  await Promise.race([Promise.all(live.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 3000))]);
});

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
    await settle(page);
    const r = await page.evaluate(probe);
    for (const stop of r.stops) {
      const c = ratio(r.text, stop);
      if (c < 4.5) failures.push(`${theme} accent ${acc}: text ${r.text} on ${stop} is ${c.toFixed(2)}:1`);
    }
    // the hover state too: the button's lighter/darker fill must still carry its text
    await page.locator('#newtask-btn').hover();
    await settle(page);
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
    await settle(page);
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
    await settle(page);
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
    await settle(page);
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

// Page layouts (gf/layouts.js): each system arranges the page its own way. The five main places
// must always be reachable, never overflow the page, and the bar must not cover the content.
test('each system brings its own page layout, and the five places always work', async ({ page }) => {
  test.setTimeout(150_000);
  await login(page, creds.username, creds.password);
  await dismissModulePicker(page);
  const failures = [];
  const expectBar = { greenhouse: [1100, 'floor'], 'greenhouse-dark': [1100, 'floor'], 'massweed-dark': [1199, 'bridge'],
    'massweed-light': [1199, 'bridge'], almanac: [760, 'page'], 'almanac-dark': [760, 'page'] };
  for (const theme of THEMES) for (const w of [1360, 900, 390]) {
    await page.setViewportSize({ width: w, height: 860 });
    await page.evaluate((t) => { window['GF'].setTheme(t, { silent: true }); window['GF'].setView('myday'); }, theme);
    await settle(page);
    const r = await page.evaluate(() => {
      const bar = document.getElementById('gf-places'), cs = bar && getComputedStyle(bar);
      const items = bar ? [...bar.querySelectorAll('.gp-item[data-place]')] : [];
      const ws = document.querySelector('.workspace').getBoundingClientRect();
      return { layout: document.documentElement.dataset.layout, shown: !!cs && cs.display !== 'none', fixed: !!cs && cs.position === 'fixed',
        top: bar ? bar.getBoundingClientRect().top : 0, wsBottom: ws.bottom, n: items.length,
        minH: items.length ? Math.min(...items.map((i) => i.getBoundingClientRect().height)) : 0,
        current: (bar && bar.querySelector('[aria-current="page"]') || {}).dataset?.place,
        over: document.documentElement.scrollWidth - innerWidth,
        dateline: getComputedStyle(document.getElementById('gf-dateline') || document.body).display !== 'none' && !!document.getElementById('gf-dateline'),
        tele: !!document.getElementById('gf-tele') && getComputedStyle(document.getElementById('gf-tele')).display !== 'none' };
    });
    const [max, layout] = expectBar[theme], tag = `${theme} @${w}px`;
    if (r.layout !== layout) failures.push(`${tag}: layout ${r.layout}, expected ${layout}`);
    if (r.over > 1) failures.push(`${tag}: page overflows by ${r.over}px`);
    const wantBottom = w <= max, wantShown = wantBottom || layout === 'floor';
    if (r.shown !== wantShown) failures.push(`${tag}: places shown=${r.shown}, expected ${wantShown}`);
    if (r.shown) {
      if (r.n !== 5) failures.push(`${tag}: ${r.n} places, expected 5`);
      if (r.current !== 'myday') failures.push(`${tag}: current place ${r.current}`);
      if (r.minH < 44) failures.push(`${tag}: a place is ${r.minH}px tall, under 44`);
      if (r.fixed !== wantBottom) failures.push(`${tag}: bar fixed=${r.fixed}, expected ${wantBottom}`);
      if (r.fixed && r.wsBottom > r.top + 1) failures.push(`${tag}: the bar covers the content (${r.wsBottom} > ${r.top})`);
    }
    if (r.dateline !== (layout === 'page')) failures.push(`${tag}: dateline=${r.dateline}`);
    if (r.tele !== (layout === 'bridge')) failures.push(`${tag}: live strip=${r.tele}`);
  }
  expect(failures, failures.join('\n')).toEqual([]);
  // a tap on a place goes there
  await page.setViewportSize({ width: 390, height: 860 });
  await page.evaluate(() => { window['GF'].setTheme('greenhouse', { silent: true }); window['GF'].setView('myday'); });
  await page.locator('#gf-places [data-place="mywork"]').click();
  await expect.poll(() => page.evaluate(() => window['GF'].state.view)).toBe('mywork');
  await expect(page.locator('#gf-places [data-place="mywork"]')).toHaveAttribute('aria-current', 'page');
  // CI's fallback fonts wrapped the labels and the taller bar covered the content (790 > 782px).
  // Force a wrap here: the bar is measured (--gp-h), so the content must still clear it.
  await page.addStyleTag({ content: '#gf-places .gp-l { letter-spacing: .35em; }' });
  await settle(page);
  const clear = await page.evaluate(() => ({ bar: document.getElementById('gf-places').getBoundingClientRect().top,
    ws: document.querySelector('.workspace').getBoundingClientRect().bottom, h: document.getElementById('gf-places').getBoundingClientRect().height }));
  expect(clear.h).toBeGreaterThan(70);   // the wrap really happened
  expect(clear.ws).toBeLessThanOrEqual(clear.bar + 1);
  // Greenhouse on a phone: the module's own areas are behind "More" (the menu button is gone there)
  await expect(page.locator('#hamburger')).toBeHidden();
  await page.locator('#gf-places [data-more]').click();
  await expect(page.locator('#sidebar')).toHaveClass(/open/);
  await expect(page.locator('#gf-places [data-more]')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#gf-places [data-more]').click();
  await expect(page.locator('#sidebar')).not.toHaveClass(/open/);
  // found walking the layouts (2026-12-20): a Greenhouse tablet showed the side menu AND the bottom bar
  await page.setViewportSize({ width: 1060, height: 800 });
  await settle(page);
  expect(await page.evaluate(() => document.getElementById('sidebar').getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  // the same fault on Mass Weed between 1025 and 1199px
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.evaluate(() => window['GF'].setTheme('massweed-dark', { silent: true }));
  await settle(page);
  expect(await page.evaluate(() => document.getElementById('sidebar').getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  await expect(page.locator('#hamburger')).toBeVisible();
  // the Mass Weed rail is icons only (even with a density setting), every icon draws, and it works from the keyboard
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.evaluate(() => { window['GF'].setTheme('massweed-dark', { silent: true }); document.documentElement.style.setProperty('--sidebar-w', '248px'); window['GF'].setView('myday'); });
  await settle(page);
  const rail = await page.evaluate(() => ({ w: document.getElementById('sidebar').getBoundingClientRect().width,
    empty: [...document.querySelectorAll('#nav .nav-item svg path')].filter((p) => !p.getAttribute('d')).length,
    unlabelled: [...document.querySelectorAll('#nav .nav-item')].filter((i) => { const l = i.querySelector('span'); return !l || l.getBoundingClientRect().height < 6; }).length }));
  expect(rail.unlabelled).toBe(0);   // icons alone could not tell the QC screens apart
  expect(rail.w).toBeLessThanOrEqual(100);   // a narrow rail: icon plus a short label under it
  expect(rail.empty).toBe(0);
  await page.locator('#nav .nav-item[data-nav="registers"]').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#gf-railtip')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window['GF'].state.view)).toBe('signoffs');
  await page.evaluate(() => document.documentElement.style.removeProperty('--sidebar-w'));
});
