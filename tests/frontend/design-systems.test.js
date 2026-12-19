'use strict';

/* ═══════════════════════════════════════════════════════════════════════
   web/gf/system.css — the design systems (docs/DESIGN-SYSTEMS-2026-12.md):
   Almanac and Greenhouse here, each light and dark with three accents;
   Mass Weed lives in mass-weed.css and keeps its hue schemes.

   What must hold, because nothing else would notice:
     · every theme sets the SAME primitives, so none silently inherits another's;
     · every theme and every accent is readable: body, quiet text, the action
       button and the three verdicts meet WCAG AA (4.5:1);
     · an accent changes the action only — never what green, amber or red mean;
     · the shared rules never name a single theme;
     · the app, the boot script and the picker agree, and Almanac is the default.
   ═══════════════════════════════════════════════════════════════════════ */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', '..', 'web');
const CSS = fs.readFileSync(path.join(WEB, 'gf', 'system.css'), 'utf8');
const INDEX = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
const CORE = fs.readFileSync(path.join(WEB, 'gf', 'core.js'), 'utf8');
const IDS = ['almanac', 'almanac-dark', 'greenhouse', 'greenhouse-dark', 'massweed-dark', 'massweed-light'];

// every declaration block whose selector is exactly `sel`, merged in order
function block(sel) {
  const esc = sel.replace(/[[\]"().^$*+?{}|\\]/g, (c) => '\\' + c);
  const re = new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`, 'g');
  const out = {};
  let m, n = 0;
  while ((m = re.exec(CSS))) {
    n++;
    for (const d of m[1].split(';')) {
      const i = d.indexOf(':');
      if (i > 0 && d.slice(0, i).trim().startsWith('--k-')) out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  assert.ok(n, `system.css has no block for ${sel}`);
  return out;
}
// a theme with an accent: its primitives and default accent, then the accent's override
const theme = (id, accent) => Object.assign({}, block(`:root[data-theme="${id}"]`),
  accent > 1 ? block(`:root[data-theme="${id}"][data-accent="${accent}"]`) : {});

const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('every theme sets the same primitives', () => {
  const want = Object.keys(theme(IDS[0], 1)).sort();
  assert.ok(want.length >= 45, `only ${want.length} primitives found`);
  for (const id of IDS) for (const a of [1, 2, 3]) assert.deepEqual(Object.keys(theme(id, a)).sort(), want, `${id} accent ${a}`);
});

test('every theme and accent meets WCAG AA', () => {
  const pairs = [
    ['--k-ink', '--k-bg'], ['--k-ink', '--k-surface'], ['--k-ink-2', '--k-surface'], ['--k-ink-3', '--k-surface'],
    ['--k-ink-3', '--k-bg'], ['--k-ink-3', '--k-surface-2'], ['--k-ink', '--k-rail'],
    ['--k-ok-fg', '--k-ok-soft'], ['--k-warn-fg', '--k-warn-soft'], ['--k-bad-fg', '--k-bad-soft'],
    ['--k-bad', '--k-surface'], ['--k-warn', '--k-surface'], ['--k-ok', '--k-surface'],
    ['--k-on-action', '--k-action'], ['--k-action-fg', '--k-action-soft'], ['--k-action', '--k-surface'],
  ];
  for (const id of IDS) {
    for (const a of [1, 2, 3]) {
      const p = theme(id, a);
      for (const [fg, bg] of pairs) {
        const r = contrast(p[fg], p[bg]);
        assert.ok(r >= 4.5, `${id} accent ${a}: ${fg} ${p[fg]} on ${bg} ${p[bg]} is ${r.toFixed(2)}:1`);
      }
    }
  }
});

test('an accent changes the action only, never a verdict', () => {
  const blocks = CSS.match(/:root\[data-theme="[a-z-]+"\]\[data-accent="\d"\]\s*\{[^}]*\}/g) || [];
  assert.equal(blocks.length, 12, 'two extra accents for each of the six themes');
  for (const b of blocks) {
    const keys = (b.match(/--k-[a-z-]+(?=:)/g) || []);
    assert.ok(keys.length && keys.every(k => k.startsWith('--k-action') || k === '--k-on-action'), b.slice(0, 80));
  }
});

test('the shared rules never name one theme', () => {
  const shared = CSS.slice(CSS.indexOf('2 · THE APPLICATION'));
  assert.ok(shared.length > 2000);
  for (const id of IDS) assert.ok(!shared.includes(`data-theme="${id}"`), `${id} is named in the shared part`);
  assert.ok(!/text-transform:\s*uppercase/.test(CSS), 'no capitals in Almanac or Greenhouse');
});

test('the app, the boot script and the picker agree; Almanac is the default; Mass Weed stays', () => {
  for (const id of IDS) {
    assert.ok(CORE.includes(`id: '${id}'`), `core.js THEMES lacks ${id}`);
    assert.ok(INDEX.includes(`'${id}'`), `the boot script lacks ${id}`);
  }
  assert.match(INDEX, /<html lang="en" data-theme="almanac">/);
  assert.ok(INDEX.indexOf('href="gf/system.css"') > INDEX.indexOf('href="gf/mass-weed.css"'), 'system.css loads last');
  assert.match(INDEX, /CORE=\['mass-weed','mass-weed-light'\]/);
  assert.ok(!INDEX.includes('skins.css'), 'the retired skins are no longer shipped');
});
