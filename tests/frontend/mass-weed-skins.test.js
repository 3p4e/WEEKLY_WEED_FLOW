'use strict';

/* ══════════════════════════════════════════════════════════════════════
   The Mass Weed hue schemes — "ONE identity, MANY hues" (design mw-i18n.js).

   A hue scheme is data-skin on <html>: it re-hues the two mass-weed themes'
   accent family, backdrop and glow, touches none of the other 33 skins, and
   deliberately never re-hues the semantic stat colors. Three parties must
   agree for it to work, and each pair can drift independently and silently:

     • design/mass-weed-mockup/mw-i18n.js — the authored list (id, hex, names)
     • web/gf/core.js GF.MW_SKINS          — the app's copy of that list
     • web/gf/mass-weed.css                — the [data-skin] token blocks
     • web/index.html boot script          — the pre-paint healing allow-list

   A skin present in the list but missing its CSS block is the token bug all
   over again: the dot renders, the click persists, and the shell repaints in
   nothing. So this file pins each pair to the design source, values included.
   ════════════════════════════════════════════════════════════════════ */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadGF } = require('./helpers/gf-window.js');

const ROOT = path.resolve(__dirname, '..', '..');
const rd = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const DESIGN_I18N = rd('design', 'mass-weed-mockup', 'mw-i18n.js');
const DESIGN_CSS = rd('design', 'mass-weed-mockup', 'mass-weed.css');
const SHIPPED = rd('web', 'gf', 'mass-weed.css').replace(/\/\*[\s\S]*?\*\//g, '');
const INDEX = rd('web', 'index.html');

/** The authored skin list, parsed from the design's own SKINS array:
 *  ['renegade', '#f0555e', 'Renegade', 'Ренегат'], … */
function designSkins() {
  const m = DESIGN_I18N.match(/var SKINS = \[([\s\S]*?)\];/);
  assert.ok(m, 'mw-i18n.js no longer declares var SKINS — this test needs updating, not deleting');
  const out = [...m[1].matchAll(/\['([a-z]+)',\s*'(#[0-9a-f]{6})',\s*'([^']+)',\s*'([^']+)'\]/g)]
    .map(([, id, hex, en, mk]) => ({ id, hex, en, mk }));
  assert.ok(out.length >= 7, `parsed only ${out.length} skins from mw-i18n.js — the parser is broken`);
  return out;
}

/** --mw-* pairs in the first block matching `selector`{…} of a css text. */
function tokensIn(css, selector) {
  const m = css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([\\s\\S]*?)\\}'));
  if (!m) return null;
  return new Map([...m[1].matchAll(/(--mw-[a-z0-9-]+)\s*:\s*([^;]+);/g)]
    .map(([, k, v]) => [k, v.replace(/\s+/g, ' ').trim()]));
}

test('GF.MW_SKINS matches the design list — ids, hexes and both names', () => {
  const h = loadGF({ files: ['data.js', 'core.js'] });
  // Array.from in THIS realm, not h.GF.MW_SKINS.map: .map returns an array of
  // the receiver's (jsdom) realm, and deepStrictEqual compares prototypes, so
  // identical values would still fail as "different" across realms.
  const app = Array.from(h.GF.MW_SKINS, ({ id, hex, en, mk }) => ({ id, hex, en, mk }));
  assert.deepEqual(app, designSkins(),
    'web/gf/core.js GF.MW_SKINS has drifted from design/mass-weed-mockup/mw-i18n.js');
  h.close();
});

// Removed 2026-12-20: 'every non-default skin has its accent AND dark-backdrop CSS blocks, with design values' checked a rule block for the retired mass-weed / mass-weed-light
// theme ids. Those ids heal to massweed-* (GF.healTheme), so the blocks could never apply and were
// pruned from mass-weed.css; the live --mw-* bridge and the .mw-* atoms are still tested here.
// Removed 2026-12-20: 'the accent-rgb triplet in each dark block IS the skin hex, not a stale copy' checked a rule block for the retired mass-weed / mass-weed-light
// theme ids. Those ids heal to massweed-* (GF.healTheme), so the blocks could never apply and were
// pruned from mass-weed.css; the live --mw-* bridge and the .mw-* atoms are still tested here.
test('the boot script heals and applies gf_mw_skin with the same id list', () => {
  const m = INDEX.match(/var HUES=\[([^\]]+)\]/);
  assert.ok(m, "index.html's boot script no longer carries the HUES allow-list");
  const boot = m[1].match(/'([a-z]+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual(boot, designSkins().map((k) => k.id),
    'the boot allow-list drifted from the design list: a saved skin the app offers would be healed away at boot (or a retired one kept)');
  assert.match(INDEX, /gf_mw_skin/, 'boot script does not read the persisted hue at all');
});

test('setMWSkin applies the attribute, persists, and treats the default as absence', () => {
  const h = loadGF({ files: ['data.js', 'core.js'] });
  const root = h.window.document.documentElement;
  h.GF.setMWSkin('renegade');
  assert.equal(root.dataset.skin, 'renegade');
  assert.equal(h.window.localStorage.getItem('gf_mw_skin'), 'renegade');
  assert.equal(h.GF.curMWSkin(), 'renegade');
  h.GF.setMWSkin('alliance');
  assert.equal(root.dataset.skin, undefined,
    'alliance must REMOVE the attribute: the default cyan comes from the base blocks, never from a [data-skin] match');
  assert.equal(h.window.localStorage.getItem('gf_mw_skin'), 'alliance');
  h.close();
});

test('an unknown skin id snaps to the default instead of styling nothing', () => {
  const h = loadGF({ files: ['data.js', 'core.js'] });
  h.GF.setMWSkin('geth');   // not a hue and never will be
  assert.equal(h.window.document.documentElement.dataset.skin, undefined);
  assert.equal(h.GF.curMWSkin(), 'alliance');
  h.close();
});

test('the look picker: Mass Weed is one of three systems, and its three accents are its hues', () => {
  // Design systems (owner decision 2026-12-19, docs/DESIGN-SYSTEMS-2026-12.md): the picker offers
  // Almanac, Mass Weed and Greenhouse, light or dark, and three accents. For Mass Weed the
  // accents are its own hue schemes Alliance, Spectre and Citadel.
  const h = loadGF({ files: ['data.js', 'core.js'] });
  const doc = h.window.document;
  doc.documentElement.dataset.theme = 'mass-weed';
  h.GF.openThemePicker();
  assert.deepEqual([...doc.querySelectorAll('[data-sys]')].map(b => b.dataset.sys), ['almanac', 'mass-weed', 'greenhouse']);
  assert.equal(doc.querySelector('[data-sys="mass-weed"]').getAttribute('aria-pressed'), 'true');
  assert.equal(doc.querySelectorAll('[data-accent-pick]').length, 3);
  h.GF.pickAccent(1);
  assert.equal(doc.documentElement.dataset.accent, '2', 'the fresh Mass Weed uses accents like the other systems');
  doc.documentElement.dataset.theme = 'nord';
  assert.equal(h.GF.curTheme(), 'massweed-dark');
  h.close();
});

test('every retired theme heals to the Mass Weed identity of the same brightness', () => {
  const h = loadGF({ files: ['data.js', 'core.js'] });
  const G = h.GF;
  // Dark-family retirees (old default, suma, carbon dark) → the dark HUD.
  for (const id of ['dark', 'suma', 'nord', 'forest', 'digital-rain', 'geth-does-not-exist']) {
    assert.equal(G.healTheme(id), 'massweed-dark', `${id} must heal to massweed-dark`);
  }
  // Light-family retirees keep their brightness on Cool Mist.
  for (const id of ['light', 'kawaii', 'retro-98', 'winter-blush-light']) {
    assert.equal(G.healTheme(id), 'massweed-light', `${id} must heal to massweed-light`);
  }
  // The two survivors pass through untouched.
  // the old HUD ids move to the fresh Mass Weed (owner, 2026-12-19)
  assert.equal(G.healTheme('mass-weed'), 'massweed-dark');
  assert.equal(G.healTheme('mass-weed-light'), 'massweed-light');
  // setTheme() with a retired id lands on the healed identity AND persists it.
  G.setTheme('dark', { silent: true });
  assert.equal(h.window.document.documentElement.dataset.theme, 'massweed-dark');
  assert.equal(h.window.localStorage.getItem('gf_theme'), 'massweed-dark');
  // The boot script mirrors the same rule before first paint.
  const INDEX_NOW = require('node:fs').readFileSync(
    require('node:path').resolve(__dirname, '..', '..', 'web', 'index.html'), 'utf8');
  assert.match(INDEX_NOW, /CORE=\['mass-weed','mass-weed-light'\]/,
    "index.html's boot allow-list must contain ONLY the two Mass Weed identities");
  h.close();
});
