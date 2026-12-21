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

/* ── Phase 5: the year documents ── */
function yearState(GF, mode, code = 'qc') {
  GF.WWF._reg.depts = [{ department_id: 'd1', code, name: 'Quality Control', name_mk: 'Контрола на квалитет' }];
  GF.WWF._reg.dept = 'd1';
  GF.WWF._reg.mode = mode;
  GF.WWF._reg.year = 2026;
  GF.WWF._reg.calc = {
    year: 2026, plan_year: 2027,
    method: { entries: 4, distinct_tasks: 4, completed: 3, weeks_with_entries: 2, first_week: '2026-W50', last_week: '2026-W51', weeks_without_entries: [1, 2] },
    bytype: [{ type: 'sop', entries: 3, completed: 2, share_pct: 75 }], bymonth: [], devsum: [], gantt: [],
    sums: { 'plan.budget': { total_mkd: 3830000, total_eur: 62276.42, total_mkd_incl_vat: 4519400, open_lines: 1, eur_rate: 61.5, vat_pct: 18 } },
    risks: { rr1: 'Висока | High' },
  };
  GF.WWF._reg.data = { locked: false, period: '2026', sections: [
    { id: 'a1', key: 'a_type', kind: 'auto', title: 'Work by type', title_mk: 'Работа по вид', definition: { auto: 'bytype' }, rows: [] },
    { id: 's1', key: 'roadmap', kind: 'table', title: 'Roadmap', title_mk: 'Патоказ',
      definition: { fill: 'unfinished', fields: [{ k: 'ms', t: 'Чекор | Milestone' }] }, rows: [] },
    { id: 's2', key: 'budget', kind: 'table', title: 'Budget', title_mk: 'Буџет',
      definition: { sum: 'amt', fields: [{ k: 'amt', t: 'Износ | Amount', type: 'amount' }] }, rows: [] },
    { id: 's3', key: 'risks', kind: 'table', title: 'Risks', title_mk: 'Ризици',
      definition: { fields: [{ k: 'level', t: 'Ниво | Level', type: 'select', opts: ['Ниска | Low', 'Средна | Medium', 'Висока | High'] }] },
      rows: [{ id: 'rr1', data: { level: '' } }] },
  ] };
}

test('year modes: tabs per department, calculated tables, sums, fill and accept', () => {
  const { GF, window } = load();
  yearState(GF, 'plan');
  const html = GF.views.registers();
  const doc = new window.DOMParser().parseFromString(html, 'text/html');
  const tabs = [...doc.querySelectorAll('.reg-modes button')].map(b => b.textContent.trim());
  assert.deepEqual(tabs, ['Week', 'Annual report 2026', 'Operational report 2026', 'Plan, roadmap, budget 2027']);
  assert.ok(html.includes('calculated') && html.includes('75 %'));            // bytype, decimal comma
  assert.ok(html.includes('MKD') && html.includes('EUR') && html.includes('VAT 18%') && html.includes('1 open lines'));
  assert.ok(doc.querySelector('button[onclick*="regFill(\'unfinished\')"]'));
  assert.ok(doc.querySelector('button[onclick*="regAcceptPlan"]'));
  const lvl = doc.querySelector('select[data-reg-k="level"] option[value=""]');
  assert.ok(lvl.textContent.includes('High') && lvl.textContent.includes('auto'));  // the automatic risk level

  const cu = load();
  yearState(cu.GF, 'annual', 'cultivation');
  const cdoc = new cu.window.DOMParser().parseFromString(cu.GF.views.registers(), 'text/html');
  assert.ok([...cdoc.querySelectorAll('.reg-modes button')].some(b => b.textContent.includes('Cultivation plan')));
});

test('a section linked to a system record: mirrored rows are read-only, typed rows stay editable', () => {
  const { window } = load();
  const GF = window.GF;
  GF.WWF._reg.depts = [{ department_id: 'd1', name: 'Quality Control' }];
  GF.WWF._reg.dept = 'd1';
  GF.WWF._reg.week = '2026-W51';
  const sec = Object.assign({}, SECTION, { key: 'dev', rows: [
    { id: 'm1', source: 'system', data: { batch: 'P050099' } },
    { id: 't1', source: 'app', data: { batch: 'TYPED-1' } }] });
  GF.WWF._reg.data = { locked: false, period: '2026-W51', sections: [sec],
                       links: { dev: { owner: 'Контрола на квалитет → OOS истраги | Quality Control → OOS investigations',
                                       fields: ['batch', 'verdict'] } } };
  const html = GF.views.registers();
  assert.match(html, /data-reg-link="dev"/);
  assert.match(html, /Quality Control → OOS investigations/);
  assert.match(html, /data-reg-system="1"/);
  // the record's fields are text; the field the module does not hold stays an input
  assert.doesNotMatch(html, /data-reg-row="m1" data-reg-sec="s1" data-reg-k="batch"/);
  assert.match(html, /data-reg-row="m1" data-reg-sec="s1" data-reg-k="sdate"/);
  assert.doesNotMatch(html, /regDelete\('m1'\)/);
  assert.match(html, /data-reg-row="t1"/);
  assert.match(html, /regDelete\('t1'\)/);
  // a section that is not linked shows no refresh
  GF.WWF._reg.data = { locked: false, period: '2026-W51', sections: [SECTION], links: {} };
  assert.doesNotMatch(GF.views.registers(), /data-reg-link/);
});

test('opening a week refreshes its linked sections once, and reads again only when something changed', async () => {
  const { window } = load();
  const GF = window.GF;
  const calls = [];
  const page = (rows) => ({ locked: false, period: '2026-W51', links: { dev: { owner: 'x | QC', fields: [] } },
                            sections: [Object.assign({}, SECTION, { key: 'dev', rows })] });
  let changed = 1;
  GF.API._req = async (method, url) => {
    calls.push(`${method} ${url.replace(/\?.*/, '')}`);
    if (url === '/workbook/departments') return [{ department_id: 'd1', name: 'Quality Control' }];
    if (method === 'POST') return { sections: { dev: { added: changed, updated: 0, removed: 0 } } };
    return page(calls.filter(c => c.startsWith('GET /registers')).length > 1 ? [{ id: 'm1', source: 'system', data: {} }] : []);
  };
  GF.WWF._reg.week = '2026-W51';
  await GF.WWF.regLoad();
  assert.deepEqual(calls, ['GET /workbook/departments', 'GET /registers/d1/2026-W51',
    'POST /registers/d1/2026-W51/fill/system', 'GET /registers/d1/2026-W51']);
  assert.equal(GF.WWF._reg.data.sections[0].rows.length, 1);
  // the same week again: no second refresh
  calls.length = 0; changed = 0;
  await GF.WWF.regLoad();
  assert.deepEqual(calls, ['GET /registers/d1/2026-W51']);
});

test('touch row editor: every field of the row, labelled, wired to the same save, none when locked', () => {
  const { GF, window } = load({ lang: 'en' });
  withData(GF, false);
  const html = GF.views.registers();
  assert.ok(html.includes("GF.WWF.regSheet('s1','r1')"), 'each row has an Edit button for the sheet');
  GF.render = { all() {} };
  GF.WWF.regSheet('s1', 'r1');
  const sheet = window.document.getElementById('reg-sheet');
  assert.ok(sheet && !sheet.hidden);
  const labels = [...sheet.querySelectorAll('.reg-sheet__f > span')].map(x => x.textContent);
  assert.deepEqual(labels, ['Batch', 'Sampled', 'Verdict']);
  assert.equal(sheet.querySelector('input[data-reg-k="batch"]').value, 'P160012');
  assert.ok(sheet.querySelector('select[data-reg-k="verdict"]').getAttribute('onchange').includes('regSaveCell'), 'saves through the same path');
  GF.WWF.regSheetClose();
  assert.equal(sheet.hidden, true);
  const ro = load({ lang: 'en' }); withData(ro.GF, true);
  assert.equal(ro.GF.views.registers().includes('regSheet('), false, 'a locked week has no editor');
});
