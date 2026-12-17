'use strict';

/* web/gf/plan-calc.js — the cultivation and drying plans on screen. What must
   hold: the calculated sections render from the server's plan (gantt with the
   "!" marks, month table with totals, the check), every server value is
   escaped, a section that is not a plan section is left to the view, and the
   fill buttons call only constant handlers. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGF } = require('./helpers/gf-window.js');

function load(lang = 'en') {
  return loadGF({
    files: ['data.js', 'core.js', 'plan-calc.js'],
    preScript: `
      window.GF = window.GF || {};
      window.GF.WWF = window.GF.WWF || {};
      window.GF.state = { view: 'registers', lang: ${JSON.stringify(lang)} };
      window.GF.render = { all: function () {} };
      window.GF.API = { user: { role: 'CU_MGR' }, token: '' };
    `,
    storage: { gf_lang: lang },
  });
}

const CALC = { plan: { kind: 'cultivation',
  gantt: { weeks: [1, 2], rows: [{ room: 'Цветање 1 (C180) | Flowering 1 (C180)', cells: ['Ц', '!Ц'] }] },
  month: [{ m: 1, cloned: 2, clones: 260, flower: 1, harvests: 0, plants: 0, dry_kg: 0 },
          { m: 'total', cloned: 2, clones: 260, flower: 1, harvests: 3, plants: 300, dry_kg: 13.5 }],
  check: [{ when: '2027-03-08', what: '<img src=x onerror=alert(1)>', todo: 'Пример | Example <b>x</b>' }],
  year: [{ a: 'Година на планот | Plan year', v: '2027' }, { a: 'Берби | Harvests', v: 4.333333 }] } };

const dom = (window, html) => new window.DOMParser().parseFromString(html, 'text/html');

test('gantt, month and check render from the plan, escaped', () => {
  const { GF, window } = load();
  const g = dom(window, GF.WWF.planAutoHtml('cp_gantt', CALC));
  const tds = [...g.querySelectorAll('tbody td')];
  assert.equal(tds[0].textContent, 'Flowering 1 (C180)');
  assert.equal(tds[2].textContent, '!Ц');
  assert.match(tds[2].getAttribute('style'), /E5484D/);
  const m = dom(window, GF.WWF.planAutoHtml('cp_month', CALC));
  const last = [...m.querySelectorAll('tbody tr')].pop();
  assert.equal(last.querySelector('b').textContent, 'Total');
  assert.ok(last.textContent.includes('13.5'));
  const c = dom(window, GF.WWF.planAutoHtml('cp_check', CALC));
  assert.equal(c.querySelector('img'), null);
  assert.equal(c.querySelector('b'), null);
  assert.ok(c.body.textContent.includes('Example <b>x</b>'));
  const y = dom(window, GF.WWF.planAutoHtml('cp_year', CALC));
  assert.ok(y.body.textContent.includes('4.33') && y.body.textContent.includes('2027'));
});

test('other sections are left to the view; week steps; Macedonian', () => {
  const { GF, window } = load('mk');
  assert.equal(GF.WWF.planAutoHtml('method', CALC), null);
  const w = dom(window, GF.WWF.planAutoHtml('dp_week', null, [{ d: '2027-03-08', e: '2027-03-10', s: 'Кастрење | Trimming', b: 'C-1', r: 'Кастрење 1 (F96) | Trimming 1 (F96)', p: '6 kg' }]));
  assert.ok(w.body.textContent.includes('2027-03-08 – 2027-03-10') && w.body.textContent.includes('Кастрење 1 (F96)'));
  assert.ok(GF.WWF.planAutoHtml('cp_week', null, []).includes('Нема чекори'));
  assert.equal(GF.WWF.planAutoHtml('cp_check', { plan: Object.assign({}, CALC.plan, { check: [] }) }).includes('✔'), true);
});

test('fill buttons call constant handlers; a missing-data answer is shown', async () => {
  const { GF, window } = load();
  const b = dom(window, GF.WWF.planFillButton('cplan')).querySelector('button');
  assert.equal(b.getAttribute('onclick'), "GF.WWF.planFill('cplan')");
  assert.equal(GF.WWF.planFillButton('unfinished'), '');
  let toast = null;
  GF.toast = (m, k) => { toast = [m, k]; };
  window.confirm = () => true;
  GF.WWF._reg = { dept: 'd1', year: 2027 };
  GF.API._req = async () => ({ miss: ['прв влез во цветање | first move into flowering'] });
  await GF.WWF.planFill('cplan');
  assert.equal(toast[1], 'error');
  assert.ok(toast[0].includes('first move into flowering'));
});

test('this week\'s steps become tasks through the week path', async () => {
  const { GF, window } = load();
  const b = dom(window, GF.WWF.planFillButton('cweek')).querySelector('button');
  assert.equal(b.getAttribute('onclick'), "GF.WWF.planFill('cweek')");
  const calls = []; let toast = null;
  GF.toast = (m, k) => { toast = [m, k]; };
  GF.WWF.regLoad = () => {};
  GF.WWF._reg = { dept: 'd1', year: 2027, week: '2026-W49' };
  GF.API._req = async (m, path) => { calls.push([m, path]); return { steps: 3, created: 2, updated: 0, unchanged: 0, left: 1, skipped: [] }; };
  await GF.WWF.planFill('cweek');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['POST', '/registers/d1/2026-W49/fill/week-steps']]);
  assert.equal(toast[1], 'success');
  assert.ok(toast[0].includes('2 tasks from the plan') && toast[0].includes('1 started tasks'));
});
