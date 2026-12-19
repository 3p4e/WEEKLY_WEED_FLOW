'use strict';

/* ═══════════════════════════════════════════════════════════════════════
   web/gf/ds.css — the design systems (docs/DESIGN-SYSTEMS-2026-12.md):
   Ledger, Greenhouse and Console, each light and dark.

   What must hold, because nothing else would notice:
     · every theme sets the SAME primitives — a theme missing one would
       silently inherit another theme's or the browser's default;
     · text is readable in every theme: body, quiet text, the action button
       and the three meanings (ok / warn / bad) meet WCAG AA (4.5:1);
     · the shared rules never name a single system, so the three cannot
       drift apart in structure;
     · the app knows the six themes, the boot script and the picker agree,
       and Ledger is the default.
   ═══════════════════════════════════════════════════════════════════════ */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', '..', 'web');
const CSS = fs.readFileSync(path.join(WEB, 'gf', 'ds.css'), 'utf8');
const INDEX = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
const CORE = fs.readFileSync(path.join(WEB, 'gf', 'core.js'), 'utf8');
const IDS = ['ds-ledger', 'ds-ledger-dark', 'ds-greenhouse', 'ds-greenhouse-dark', 'ds-console', 'ds-console-light'];

function primitives(id) {
  const m = new RegExp(`:root\\[data-theme="${id}"\\]\\s*\\{([^}]*)\\}`).exec(CSS);
  assert.ok(m, `ds.css has no block for ${id}`);
  const out = {};
  for (const d of m[1].split(';')) {
    const i = d.indexOf(':');
    if (i > 0 && d.slice(0, i).trim().startsWith('--k-')) out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return out;
}

const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('every theme sets the same primitives', () => {
  const want = Object.keys(primitives(IDS[0])).sort();
  assert.ok(want.length >= 45, `only ${want.length} primitives found`);
  for (const id of IDS) assert.deepEqual(Object.keys(primitives(id)).sort(), want, id);
});

test('text meets WCAG AA in every theme', () => {
  const pairs = [
    ['--k-ink', '--k-bg'], ['--k-ink', '--k-surface'], ['--k-ink-2', '--k-surface'], ['--k-ink-3', '--k-surface'],
    ['--k-ink-3', '--k-bg'], ['--k-ink-3', '--k-surface-2'], ['--k-ink', '--k-rail'],
    ['--k-on-action', '--k-action'], ['--k-action-fg', '--k-action-soft'],
    ['--k-ok-fg', '--k-ok-soft'], ['--k-warn-fg', '--k-warn-soft'], ['--k-bad-fg', '--k-bad-soft'],
    ['--k-bad', '--k-surface'], ['--k-warn', '--k-surface'], ['--k-ok', '--k-surface'], ['--k-action', '--k-surface'],
  ];
  for (const id of IDS) {
    const p = primitives(id);
    for (const [fg, bg] of pairs) {
      const r = contrast(p[fg], p[bg]);
      assert.ok(r >= 4.5, `${id}: ${fg} ${p[fg]} on ${bg} ${p[bg]} is ${r.toFixed(2)}:1`);
    }
  }
});

test('the shared rules never name one system', () => {
  const shared = CSS.slice(CSS.indexOf('2 · THE APPLICATION'));
  assert.ok(shared.length > 2000);
  for (const id of IDS) assert.ok(!shared.includes(`"${id}"`), `${id} is named in the shared part`);
  assert.ok(!/text-transform:\s*uppercase/.test(CSS), 'no capitals in the design systems');
});

test('the app, the boot script and the picker agree on the six themes; Ledger is the default', () => {
  for (const id of IDS) {
    assert.ok(CORE.includes(`id: '${id}'`), `core.js THEMES lacks ${id}`);
    assert.ok(INDEX.includes(`'${id}'`), `the boot script lacks ${id}`);
  }
  assert.match(INDEX, /<html lang="en" data-theme="ds-ledger">/);
  assert.match(INDEX, /href="gf\/ds\.css"/);
  assert.ok(INDEX.indexOf('href="gf/ds.css"') > INDEX.indexOf('href="gf/mass-weed.css"'), 'ds.css loads last');
  // Mass Weed stays selectable: the earlier look is not deleted
  assert.match(INDEX, /CORE=\['mass-weed','mass-weed-light'\]/);
});
