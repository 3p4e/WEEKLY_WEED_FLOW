'use strict';
/* Department colours per design system: every palette covers every department,
   and each colour is readable on its system's surface (3:1, the WCAG level for
   graphics such as dots, bars and borders). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGF } = require('./helpers/gf-window.js');
const SURF = { 'almanac': '#FFFFFF', 'almanac-dark': '#171C19', 'massweed-dark': '#0C1A2B', 'massweed-light': '#F7FAFD', 'greenhouse': '#FFFFFF', 'greenhouse-dark': '#1A2317' };
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]
  .map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
  .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); };
const ratio = (a, b) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05); };

test('every design system gives every department a colour readable on its surface', () => {
  const h = loadGF({ files: ['data.js', 'core.js'] });
  const G = h.GF;
  for (const [id, surf] of Object.entries(SURF)) {
    const pal = G.DEPT_PALETTES[id];
    assert.ok(pal && pal.length >= G.DEPTS.length, `${id} covers all ${G.DEPTS.length} departments`);
    G.applyDeptPalette(id);
    G.DEPTS.forEach((d) => assert.ok(ratio(d.color, surf) >= 3, `${id} ${d.id} ${d.color} on ${surf}: ${ratio(d.color, surf).toFixed(2)}:1`));
  }
  G.setTheme('almanac', { silent: true });
  assert.equal(G.DEPTS[0].color, G.DEPT_PALETTES.almanac[0], 'setTheme applies the palette');
  h.close();
});
