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

// Avatar initials: whichever of white / near-black has the higher contrast on the person's colour.
test('avatar initials stay readable on any person colour', () => {
  const h = loadGF({ files: ['data.js', 'core.js', 'render.js'] });
  const G = h.GF;
  const hexes = ['#E5484D', '#2FD9D9', '#F2B33D', '#7A5BE0', '#A6E36E', '#1F5FA8', '#D6336C', '#C6B58A', '#FFFFFF', '#000000', '#5F8575', '#8EC2FF'];
  for (const bg of hexes) {
    const ink = G.avatarInk(bg);
    assert.ok(ratio(ink === '#fff' ? '#FFFFFF' : '#0B1512', bg) >= Math.min(4.5, Math.max(ratio('#FFFFFF', bg), ratio('#0B1512', bg))) - 0.01,
      `${bg}: ${ink} is not the better ink`);
    assert.ok(Math.max(ratio('#FFFFFF', bg), ratio('#0B1512', bg)) >= 4.5, `${bg} has no readable ink at all`);
  }
  h.close();
});

// Plant-phase colours (Cultivation and Facility) per system: readable as text on the system's own surface.
test('every design system gives every plant phase a text-readable colour', () => {
  const h = loadGF({ files: ['data.js', 'core.js'] });
  const G = h.GF;
  for (const [id, surf] of Object.entries(SURF)) {
    const pal = G.PHASE_PALETTES[id];
    assert.equal(pal.length, G.PHASE_KEYS.length, `${id} covers every phase`);
    pal.forEach((c, i) => assert.ok(ratio(c, surf) >= 4.5, `${id} ${G.PHASE_KEYS[i]} ${c} on ${surf}: ${ratio(c, surf).toFixed(2)}:1`));
    G.applyDeptPalette(id);
    assert.equal(G.phaseColor('veg', '#fallback'), pal[2], `${id} applies`);
  }
  G.applyDeptPalette('some-other-theme');
  assert.equal(G.phaseColor('veg', '#fallback'), '#fallback', 'other themes keep the original colour');
  h.close();
});
