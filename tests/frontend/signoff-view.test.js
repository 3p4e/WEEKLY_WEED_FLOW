'use strict';

/* ══════════════════════════════════════════════════════════════════════
   web/gf/signoff-view.js — the three-step sign-off of a department's weekly
   report (Phase 4 / D4 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md).

   What must hold: the lines render with the workbook's role labels in the
   reader's language; only a line the server says you may sign has a Sign
   button; the sign form asks for the password and shows the submit checks
   (as warnings) for "prepared"; a reopen form needs a reason; the password
   field is cleared after a failed attempt; the nav item is for elevated roles.
   ════════════════════════════════════════════════════════════════════ */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGF } = require('./helpers/gf-window.js');

function load(lang = 'en') {
  return loadGF({
    files: ['data.js', 'core.js', 'signoff-view.js'],
    storage: { gf_lang: lang },
    preScript: `
      window.GF = window.GF || {};
      window.GF.views = window.GF.views || {};
      window.GF.WWF = window.GF.WWF || {};
      window.GF.WWF._registerFullPageView = function (spec) { window.__reg = spec; };
      window.GF.render = { all: function () {}, sidebar: function () {} };
      window.GF.API = { user: { role: 'QA_MGR' }, token: 't', base: '', _headers: function () { return {}; } };
    `,
  });
}

const STATE = {
  applies: true, status: 'draft', next_step: 'prepared', can_reopen: false,
  statements: { prepared: 'Го подготвив и го поднесувам овој извештај | I prepared this report and submit it' },
  checks: ['Issue with no resolution date | Проблем без рок: И-1 HPLC column worn'],
  superseded: [], events: [],
  lines: [
    { step: 'prepared', label: 'Подготвено од (Менаџер на КК) | Prepared (QC Manager)', workbook_role: 'QC Manager', roles: ['QC_MGR'], signoff: null, can_sign: true },
    { step: 'reviewed', label: 'Прегледано од (QA) | Reviewed (QA)', workbook_role: 'QA', roles: ['QA_MGR'], signoff: null, can_sign: false },
    { step: 'approved', label: 'Одобрено од (QP) | Approved (QP)', workbook_role: 'QP', roles: ['QP'], signoff: null, can_sign: false },
  ],
};

test('the nav item is for elevated roles', () => {
  const { window } = load();
  assert.equal(window.__reg.key, 'signoffs');
  assert.equal(window.__reg.guard(), true);
  window.GF.API.user.role = 'USER';
  assert.equal(window.__reg.guard(), false);
});

test('lines show the workbook roles in the reader\'s language; only a signable line has a button', () => {
  const { GF, window } = load('en');
  GF.WWF._so.byDoc.d1 = { state: JSON.parse(JSON.stringify(STATE)) };
  const doc = new window.DOMParser().parseFromString(GF.WWF.soPanel('d1'), 'text/html');
  const text = doc.body.textContent;
  assert.ok(text.includes('Prepared (QC Manager)') && text.includes('Approved (QP)'));
  assert.ok(!text.includes('Менаџер на КК'));
  assert.equal(doc.querySelectorAll('button[onclick*="soOpen"][onclick*="\'sign\'"]').length, 1);

  const mk = load('mk');
  mk.GF.WWF._so.byDoc.d1 = { state: JSON.parse(JSON.stringify(STATE)) };
  assert.ok(mk.GF.WWF.soPanel('d1').includes('Подготвено од (Менаџер на КК)'));
});

test('the prepared sign form asks for the password and shows the checks as warnings', () => {
  const { GF, window } = load('en');
  GF.WWF._so.byDoc.d1 = { state: JSON.parse(JSON.stringify(STATE)) };
  GF.WWF._so.form = { docId: 'd1', kind: 'sign', step: 'prepared' };
  const doc = new window.DOMParser().parseFromString(GF.WWF.soPanel('d1'), 'text/html');
  assert.equal(doc.querySelector('#so-pw').getAttribute('type'), 'password');
  const text = doc.body.textContent;
  assert.ok(text.includes('I prepared this report and submit it'));
  assert.ok(text.includes('HPLC column worn') && text.includes('do not block'));
  assert.ok(text.includes('locks it, with its registers'));
});

test('a signed line shows who signed, and the reopen form needs a reason', async () => {
  const { GF, window } = load('en');
  const s = JSON.parse(JSON.stringify(STATE));
  s.status = 'locked'; s.next_step = 'reviewed'; s.can_reopen = true; s.checks = [];
  s.lines[0].signoff = { signer_name: 'QC Person', signer_role: 'QC_MGR', signed_at: '2026-12-18T12:00:00Z',
                         statement: STATE.statements.prepared };
  s.lines[0].can_sign = false;
  GF.WWF._so.byDoc.d1 = { state: s };
  let html = GF.WWF.soPanel('d1');
  assert.ok(html.includes('QC Person') && html.includes('QC_MGR'));
  assert.ok(html.includes('soOpen(\'d1\',\'reopen\')'));

  GF.WWF._so.form = { docId: 'd1', kind: 'reopen' };
  window.document.body.innerHTML = GF.WWF.soPanel('d1');
  let posted = null;
  GF.API._req = async (m, p, b) => { posted = [m, p, b]; return {}; };
  window.document.getElementById('so-reason').value = 'short';
  window.document.getElementById('so-pw').value = 'pw';
  await GF.WWF.soReopen();
  assert.equal(posted, null, 'a reason under 10 characters is not sent');
});

test('a failed signature clears the password field', async () => {
  const { GF, window } = load('en');
  GF.WWF._so.byDoc.d1 = { state: JSON.parse(JSON.stringify(STATE)) };
  GF.WWF._so.form = { docId: 'd1', kind: 'sign', step: 'prepared' };
  window.document.body.innerHTML = GF.WWF.soPanel('d1');
  GF.API._req = async () => { throw new Error('Not signed — re-authentication failed'); };
  GF.toast = () => {};
  const pw = window.document.getElementById('so-pw');
  pw.value = 'wrong';
  await GF.WWF.soSign();
  assert.equal(pw.value, '');
});
