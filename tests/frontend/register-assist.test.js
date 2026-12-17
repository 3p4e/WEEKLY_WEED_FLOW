'use strict';

/* web/gf/register-assist.js — the register assistant's review window (Phase 7
   of docs/CONSOLIDATION-WORKBOOKS-2026-12.md). What must hold: nothing is
   pre-ticked, model text is escaped and never reaches a handler, the person's
   edits survive a re-render and are sent with the ticked items only, a delete
   shows the row it removes, and a proposal for another week is not shown. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGF } = require('./helpers/gf-window.js');

function load(lang = 'en') {
  const env = loadGF({
    files: ['data.js', 'core.js', 'registers-view.js', 'register-assist.js'],
    preScript: `
      window.GF = window.GF || {};
      window.GF.views = window.GF.views || {};
      window.GF.WWF = window.GF.WWF || {};
      window.GF.WWF._registerFullPageView = function () {};
      window.GF.state = { view: 'registers', lang: ${JSON.stringify(lang)} };
      window.GF.render = { all: function () {}, sidebar: function () {} };
      window.GF.API = { user: { role: 'QC_MGR' }, token: '' };
    `,
    now: '2026-12-16T12:00:00',
    storage: { gf_lang: lang },
  });
  const { GF } = env;
  Object.assign(GF.WWF._reg, { dept: 'd1', week: '2026-W51', mode: 'weekly', data: { locked: false, sections: [
    { id: 's1', key: 'issues', kind: 'table', title: 'Issues', title_mk: 'Проблеми', definition: { fields: [
      { k: 'issue', t: 'Проблем | Issue', type: 'textarea' }, { k: 'owner', t: 'Носител | Owner', type: 'text' }] },
      rows: [{ id: 'row-1', data: { issue: 'HPLC column worn', owner: 'Ana' } }] }] } });
  Object.assign(GF.WWF._ra, { open: true, p: { id: 'p1', department_id: 'd1', period: '2026-W51', mode: 'weekly',
    status: 'pending', summary: '<img src=x onerror=alert(1)>',
    actions: [
      { op: 'add', place: 'issues', fields: { issue: 'Chamber "alarm"' }, why: '<b>new</b>' },
      { op: 'delete', place: 'issues', row: 'r1', row_id: 'row-1', why: '' }],
    dropped: [{ index: 2, reason: 'unknown place' }] } });
  return env;
}

const dom = (window, html) => new window.DOMParser().parseFromString(html, 'text/html');

test('review window: nothing pre-ticked, everything escaped, the deleted row shown', () => {
  const { GF, window } = load();
  const html = GF.WWF.raHtml();
  const d = dom(window, html);
  assert.equal(d.querySelectorAll('input[type=checkbox]').length, 2);
  assert.equal(d.querySelectorAll('input[type=checkbox]:checked').length, 0);
  assert.equal(d.querySelector('img'), null);
  assert.equal(d.querySelector('b'), null);
  assert.ok(!/onchange="[^"]*Chamber/.test(html), 'model text never reaches a handler');
  assert.equal(d.querySelector('input[data-k="issue"]').value, 'Chamber "alarm"');
  assert.ok([...d.querySelectorAll('input[disabled]')].some(i => i.value === 'HPLC column worn'));
  assert.ok(d.body.textContent.includes('Item 3 not used: unknown place'));
  assert.ok(d.querySelector('button[onclick="GF.WWF.raApply()"]').disabled, 'nothing ticked, nothing to apply');
});

test('apply sends the ticked items and the edits of those items only', async () => {
  const { GF, window } = load();
  const sent = [];
  GF.API._req = async (m, path, body) => { sent.push([m, path, body]); return { ...GF.WWF._ra.p, status: 'applied' }; };
  GF.WWF.regLoad = () => {};
  GF.toast = () => {};
  GF.WWF.raEdit(0, 'issue', 'Chamber alarm, room 3');
  GF.WWF.raTick(0, true);
  const d = dom(window, GF.WWF.raHtml());
  assert.equal(d.querySelector('input[data-k="issue"]').value, 'Chamber alarm, room 3', 'the edit survives a re-render');
  await GF.WWF.raApply();
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [['POST', '/registers/assist/p1/apply',
    { accept: [0], fields: { 0: { issue: 'Chamber alarm, room 3' } } }]]);
  assert.ok(GF.WWF.raHtml().includes('GF.WWF.raUndo()'));
});

test('a proposal for another week is not shown; Macedonian labels', () => {
  const { GF, window } = load('mk');
  assert.ok(dom(window, GF.WWF.raHtml()).body.textContent.includes('Избриши ред'));
  GF.WWF._reg.week = '2026-W52';
  const html = GF.WWF.raHtml();
  assert.ok(!html.includes('raTick') && GF.WWF._ra.p === null);
});
