'use strict';

/* web/gf/decisions-view.js — the executive loop (Phase 6 of
   docs/CONSOLIDATION-WORKBOOKS-2026-12.md): executives decide the departments'
   requests and give directives; department managers see them read-only. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGF } = require('./helpers/gf-window.js');

function load(role, lang = 'en') {
  return loadGF({
    files: ['data.js', 'core.js', 'decisions-view.js'],
    storage: { gf_lang: lang },
    preScript: `
      window.GF = window.GF || {};
      window.GF.views = window.GF.views || {};
      window.GF.WWF = window.GF.WWF || {};
      window.GF.WWF._registerFullPageView = function (spec) { window.__reg = spec; };
      window.GF.render = { all: function () {}, sidebar: function () {} };
      window.GF.API = { user: { role: ${JSON.stringify(role)} }, token: 't' };
    `,
  });
}

function seed(GF) {
  Object.assign(GF.WWF._dec, {
    year: 2026,
    req: { counts: { requests: 2, undecided: 1 }, requests: [
      { request_key: 'i:qc:iss:1', department_name: 'Quality Control', source: 'issue', text: 'И-1 HPLC column worn',
        first_seen: '2026-W51', decision: null },
      { request_key: 'i:qc:annual.decisions:r:0', department_name: 'Quality Control', source: 'annual.decisions',
        text: 'Second HPLC system', first_seen: '2026',
        decision: { decision: 'approved', label: 'Одобрено | Approved', note: 'Q1 2027' } }] },
    dirs: [{ id: 'd1', title: 'Close every open CAPA', department_id: null, status: 'open', priority: 'high' }],
    ans: [{ department_name: 'Quality Control', direction: 'Close every open CAPA', answer: 'Two left', state: 'Во тек | In progress' }],
  });
}

test('an executive can decide and give directives', () => {
  const { GF, window } = load('CEO');
  seed(GF);
  const doc = new window.DOMParser().parseFromString(GF.views.decisions(), 'text/html');
  assert.equal(doc.querySelectorAll('button[onclick*="decDecide"]').length, 2);
  assert.ok(doc.querySelector('#dir-title') && doc.querySelector('button[onclick*="decAddDirective"]'));
  const text = doc.body.textContent;
  assert.ok(text.includes('waiting since 2026-W51') && text.includes('Approved') && text.includes('Q1 2027'));
  assert.ok(text.includes('1 undecided of 2'));
  assert.ok(text.includes('Two left') && text.includes('In progress'));          // the department's answer
});

test('a department manager sees the same register read-only', () => {
  const { GF, window } = load('QC_MGR', 'mk');
  seed(GF);
  const doc = new window.DOMParser().parseFromString(GF.views.decisions(), 'text/html');
  assert.equal(doc.querySelectorAll('button[onclick*="decDecide"]').length, 0);
  assert.equal(doc.querySelector('#dir-title'), null);
  assert.ok(doc.body.textContent.includes('Одобрено'));
  assert.equal(window.__reg.guard(), true);
  window.GF.API.user.role = 'USER';
  assert.equal(window.__reg.guard(), false);
});
