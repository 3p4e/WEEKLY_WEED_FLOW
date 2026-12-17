'use strict';

/* ══════════════════════════════════════════════════════════════════════
   web/gf/registers-view.js — the department registers (Phase 3 of
   docs/CONSOLIDATION-WORKBOOKS-2026-12.md).

   What must hold: the R14 week a register page opens on (a weekend already
   belongs to the next Friday's report), fields rendered by the workbook's own
   types and options in the current language, the decision mark on fields a
   person must decide, and a locked week rendered read-only.
   ════════════════════════════════════════════════════════════════════ */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGF } = require('./helpers/gf-window.js');

function load({ today = '2026-12-16', lang = 'en' } = {}) {
  return loadGF({
    files: ['data.js', 'core.js', 'registers-view.js'],
    preScript: `
      window.GF = window.GF || {};
      window.GF.views = window.GF.views || {};
      window.GF.WWF = window.GF.WWF || {};
      window.GF.WWF._registerFullPageView = function (spec) { window.__reg = spec; };
      window.GF.state = { view: 'registers', lang: ${JSON.stringify(lang)} };
      window.GF.render = { all: function () {}, sidebar: function () {} };
      window.GF.API = { user: { role: 'QC_MGR' }, token: '' };
    `,
    now: `${today}T12:00:00`,
    storage: { gf_lang: lang },   // core.js takes the language from here at load
  });
}

const SECTION = {
  id: 's1', key: 'tests', kind: 'table', title: 'Samples and tests', title_mk: 'Примероци и испитувања',
  definition: { h: 'Секој примерок | Every sample', fields: [
    { k: 'batch', t: 'Серија | Batch', type: 'text' },
    { k: 'sdate', t: 'Земен | Sampled', type: 'date' },
    { k: 'verdict', t: 'Оцена | Verdict', type: 'select', decision: true,
      opts: ['Одговара | Complies', 'Не одговара | Does not comply'] },
  ] },
  rows: [{ id: 'r1', data: { batch: 'P160012', verdict: 'Одговара | Complies' } }],
};

function withData(GF, locked) {
  GF.WWF._reg.depts = [{ department_id: 'd1', name: 'Quality Control', name_mk: 'Контрола на квалитет' }];
  GF.WWF._reg.dept = 'd1';
  GF.WWF._reg.week = '2026-W51';
  GF.WWF._reg.data = { locked, period: '2026-W51', sections: [SECTION] };
}

test('registers nav item is registered for elevated roles only', () => {
  const { window } = load();
  assert.equal(window.__reg.key, 'registers');
  assert.equal(window.__reg.guard(), true);
  window.GF.API.user.role = 'USER';
  assert.equal(window.__reg.guard(), false);
});

test('the page opens on the R14 week: Mon–Fri its own ISO week, the weekend the next one', () => {
  for (const [today, week] of [['2026-12-16', '2026-W51'], ['2026-12-18', '2026-W51'],
                               ['2026-12-19', '2026-W52'], ['2026-12-20', '2026-W52'],
                               ['2027-01-01', '2026-W53'], ['2027-01-02', '2027-W01']]) {
    const { GF } = load({ today });
    assert.equal(GF.WWF.regCurrentWeek(), week, today);
  }
});

test('week navigation crosses the year boundary by ISO weeks', () => {
  const { GF } = load();
  GF.WWF.regLoad = () => {};
  GF.WWF._reg.week = '2026-W53';
  GF.WWF.regShiftWeek(1);
  assert.equal(GF.WWF._reg.week, '2027-W01');
  GF.WWF.regShiftWeek(-2);
  assert.equal(GF.WWF._reg.week, '2026-W52');
});

test('fields follow the workbook definition, in the current language, with the decision mark', () => {
  const { GF, window } = load({ lang: 'en' });
  withData(GF, false);
  const html = GF.views.registers();
  const doc = new window.DOMParser().parseFromString(html, 'text/html');
  const ths = [...doc.querySelectorAll('th')].map(th => th.textContent.trim());
  assert.deepEqual(ths.slice(0, 3).map(t => t.replace(/\s*⚖$/, '')), ['Batch', 'Sampled', 'Verdict']);
  assert.ok(ths[2].endsWith('⚖'), 'the verdict is a person\'s decision');
  assert.equal(doc.querySelector('input[data-reg-k="sdate"]').getAttribute('type'), 'date');
  const sel = doc.querySelector('select[data-reg-k="verdict"]');
  assert.equal(sel.querySelector('option[selected]').textContent, 'Complies');
  assert.ok(html.includes('Every sample'));
  assert.ok(doc.querySelector('button[onclick*="regAddRow"]'));

  const mk = load({ lang: 'mk' });
  withData(mk.GF, false);
  assert.ok(mk.GF.views.registers().includes('Оцена'));
});

test('a locked week is read-only', () => {
  const { GF, window } = load();
  withData(GF, true);
  const html = GF.views.registers();
  const doc = new window.DOMParser().parseFromString(html, 'text/html');
  assert.equal(doc.querySelectorAll('input, textarea, select[data-reg-k]').length, 0);
  assert.equal(doc.querySelector('button[onclick*="regAddRow"]'), null);
  assert.ok(html.includes('P160012') && html.includes('🔒'));
});
