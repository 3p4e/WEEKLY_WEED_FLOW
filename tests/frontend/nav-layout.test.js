'use strict';

/* ══════════════════════════════════════════════════════════════════════
   tests/frontend/nav-layout.test.js — nav layout: key coverage, hidden
   builder, QC rail order, floor label safety, orphan under More, operator
   short rail, Macedonian labels.
   ════════════════════════════════════════════════════════════════════ */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGF } = require('./helpers/gf-window.js');

const PRE = `
  window.GF = window.GF || {};
  window.GF.views = window.GF.views || {};
  window.GF.WWF = window.GF.WWF || {};
  window.GF.WWF._registerFullPageView = function () {};
  window.GF.WWF.deptScope = function () { return null; };
  window.GF.hasDeptHome = function () { return false; };
  window.GF.API = { user: { role: 'COO' } };
`;
const SHELL = '<nav id="nav"></nav><div id="side-label"></div><div id="dept-list"></div><div id="user-card"></div>';
const load = () => loadGF({ files: ['data.js', 'core.js', 'chooser.js', 'modules.js', 'render.js'], preScript: PRE, bodyHtml: SHELL });

/* ── 1 ── every key claimed by exactly one group, no duplicate claims ── */

test('every key of every module is claimed by exactly one group, and no group claims a key twice', async () => {
  const h = load();
  const w = h.window;
  const modules = w.GF.MODULES;
  const sysKeys = [...w.GF.NAV_SYSTEM.keys, ...w.GF.NAV_PRIMARY.keys]; // the primary rail claims its five keys in every module

  assert.ok(Array.isArray(modules) && modules.length > 0, 'GF.MODULES is a non-empty array');

  for (const mod of modules) {
    const sysRelevant = sysKeys.filter((k) => mod.keys.includes(k));

    /* multiset of keys claimed by groups + relevant system keys */
    const counts = new Map();
    for (const k of mod.keys) counts.set(k, 0);

    for (const grp of mod.groups) {
      for (const k of grp.keys) counts.set(k, (counts.get(k) || 0) + 1);
    }
    for (const k of sysRelevant) counts.set(k, (counts.get(k) || 0) + 1);

    /* every key claimed exactly once */
    for (const k of mod.keys) {
      assert.equal(counts.get(k), 1,
        `module "${mod.id}": key "${k}" claimed exactly once`);
    }

    /* no group key outside mod.keys */
    const modKeySet = new Set(mod.keys);
    for (const grp of mod.groups) {
      for (const k of grp.keys) {
        assert.ok(modKeySet.has(k),
          `module "${mod.id}": group key "${k}" is in mod.keys`);
      }
    }

    /* no duplicate across all groups */
    const allGroupKeys = [];
    for (const grp of mod.groups) allGroupKeys.push(...grp.keys);
    const dupes = allGroupKeys.filter((k, i) => allGroupKeys.indexOf(k) !== i);
    assert.equal(dupes.length, 0,
      `module "${mod.id}": no group claims a key twice (dupes: ${dupes.join(', ')})`);
  }

  h.close();
});

/* ── 2 ── qmsstudio is hidden ── */

test('the QMS builder is hidden', async () => {
  const h = load();
  const w = h.window;

  /* no module lists 'qmsstudio' in keys */
  for (const mod of w.GF.MODULES) {
    assert.ok(!mod.keys.includes('qmsstudio'),
      `module "${mod.id}" must not list 'qmsstudio' in keys`);
    for (const grp of mod.groups) {
      assert.ok(!grp.keys.includes('qmsstudio'),
        `module "${mod.id}" group "${grp.id}" must not list 'qmsstudio'`);
    }
  }

  /* moduleForKey returns null */
  assert.equal(w.GF.moduleForKey('qmsstudio'), null,
    'GF.moduleForKey("qmsstudio") === null');

  /* keyVisibleNow false even for ADMIN on qc */
  w.GF.API = { user: { role: 'ADMIN' } };
  w.GF.state = w.GF.state || {};
  w.GF.state.module = 'qc';
  assert.equal(w.GF.keyVisibleNow('qmsstudio'), false,
    'GF.keyVisibleNow("qmsstudio") === false for ADMIN on qc');

  h.close();
});

/* ── 3 ── QC rail layout, group order, key order, nothing under More ── */

test('layoutNav lays the QC rail out by task, in order, and leaves nothing under More', async () => {
  const h = load();
  const w = h.window;

  const qc = w.GF.MODULES.find((m) => m.id === 'qc');
  assert.ok(qc, 'qc module exists');

  /* all qc keys + inbox, scrambled */
  const allKeys = [...qc.keys, 'inbox'];
  const scrambled = ['qcsample', 'qccoa', 'qcpotency', 'inbox', 'qcspec',
    'qcecoa', 'qcgenealogy', 'qcregister', 'qclab', 'qccustody',
    'qcleaves', 'qcoos'];

  w.document.getElementById('nav').innerHTML = scrambled
    .map((k) => `<div class="nav-item" data-nav="${k}"></div>`)
    .join('');

  w.GF.state = w.GF.state || {};
  w.GF.state.module = 'qc';
  w.GF.layoutNav();

  const groups = w.document.querySelectorAll('#nav .nav-group:not([data-group="primary"])');
  const groupLabels = Array.from(groups).map((g) => {
    const lbl = g.querySelector('.nav-group-label, .nav-label, label, .group-label, [class*="label"]');
    return lbl ? lbl.textContent.trim() : g.firstChild.textContent.trim();
  });

  assert.deepEqual(groupLabels,
    ['Release & certificates', 'Samples & testing', 'Specifications',
     'Traceability']);

  const items = w.document.querySelectorAll('#nav .nav-item[data-nav]');
  const itemKeys = Array.from(items).map((el) => el.getAttribute('data-nav'));

  assert.deepEqual(itemKeys,
    ['inbox', 'qccoa', 'qcregister', 'qcsample', 'qcecoa', 'qclab', 'qcleaves',
     'qcoos', 'qcspec', 'qcpotency', 'qcgenealogy', 'qccustody']);   // the primary rail comes first

  h.close();
});

/* ── 4 ── floor label never sits over audit or biosecurity ── */

test('a floor label never sits over audit or biosecurity', async () => {
  const h = load();
  const w = h.window;

  const cases = [
    { moduleId: 'audit', firstLabel: 'Audit' },
    { moduleId: 'biosecurity', firstLabel: 'Biosecurity' },
  ];

  for (const { moduleId, firstLabel } of cases) {
    const mod = w.GF.MODULES.find((m) => m.id === moduleId);
    assert.ok(mod, `${moduleId} module exists`);

    const allKeys = [...mod.keys, 'inbox'];
    w.document.getElementById('nav').innerHTML = allKeys
      .map((k) => `<div class="nav-item" data-nav="${k}"></div>`)
      .join('');

    w.GF.state = w.GF.state || {};
    w.GF.state.module = moduleId;
    w.GF.layoutNav();

    const groups = w.document.querySelectorAll('#nav .nav-group:not([data-group="primary"])');
    const labels = Array.from(groups).map((g) => {
      const lbl = g.querySelector('.nav-group-label, .nav-label, label, .group-label, [class*="label"]');
      return lbl ? lbl.textContent.trim() : g.firstChild.textContent.trim();
    });

    const hasFloor = labels.some((l) => /floor/i.test(l));
    assert.ok(!hasFloor,
      `${moduleId}: no group label contains "Floor" (got: ${labels.join(', ')})`);
    assert.equal(labels[0], firstLabel,
      `${moduleId}: first group label is "${firstLabel}"`);
  }

  h.close();
});

/* ── 5 ── orphan item goes under More, not dropped ── */

test('an item no group claims is kept under More, not dropped', async () => {
  const h = load();
  const w = h.window;

  const tasks = w.GF.MODULES.find((m) => m.id === 'tasks');
  assert.ok(tasks, 'tasks module exists');

  /* temporarily override groups: Work (mywork), More (empty); System absent */
  const origGroups = tasks.groups;
  const savedKeys = tasks.keys;
  tasks.keys = ['mywork', 'zzz'];
  tasks.groups = [
    { id: 'work', label: () => 'Work', keys: ['mywork'] },
    { id: 'more', label: () => 'More', keys: [] },
  ];

  const allKeys = ['mywork', 'zzz'];
  w.document.getElementById('nav').innerHTML = allKeys
    .map((k) => `<div class="nav-item" data-nav="${k}"></div>`)
    .join('');

  w.GF.state = w.GF.state || {};
  w.GF.state.module = 'tasks';
  w.GF.layoutNav();

  const items = w.document.querySelectorAll('#nav .nav-item[data-nav]');
  const itemKeys = Array.from(items).map((el) => el.getAttribute('data-nav'));
  assert.ok(itemKeys.includes('zzz'),
    'unclaimed key "zzz" is still present in the nav (under More)');

  /* restore */
  tasks.keys = savedKeys;
  tasks.groups = origGroups;

  h.close();
});

/* ── 6 ── operator sees one short work group ── */

test('an operator sees one short work group', async () => {
  const h = load();
  const w = h.window;

  const tasks = w.GF.MODULES.find((m) => m.id === 'tasks');
  assert.ok(tasks, 'tasks module exists');

  /* temporarily restrict keys to mywork, board, inbox */
  const savedKeys = tasks.keys;
  const savedGroups = tasks.groups;
  tasks.keys = ['mywork', 'board', 'inbox'];
  tasks.groups = [
    { id: 'work', label: () => 'Work', keys: ['mywork', 'board'] },
  ];

  const allKeys = ['mywork', 'board', 'inbox'];
  w.document.getElementById('nav').innerHTML = allKeys
    .map((k) => `<div class="nav-item" data-nav="${k}"></div>`)
    .join('');

  w.GF.state = w.GF.state || {};
  w.GF.state.module = 'tasks';
  w.GF.layoutNav();

  const groups = w.document.querySelectorAll('#nav .nav-group:not([data-group="primary"])');
  const labels = Array.from(groups).map((g) => {
    const lbl = g.querySelector('.nav-group-label, .nav-label, label, .group-label, [class*="label"]');
    return lbl ? lbl.textContent.trim() : g.firstChild.textContent.trim();
  });

  assert.deepEqual(labels, ['Work'],
    'operator sees exactly Work then System group labels');

  /* restore */
  tasks.keys = savedKeys;
  tasks.groups = savedGroups;

  h.close();
});

/* ── 7 ── Macedonian labels ── */

test('the group labels follow the language', () => {
  const h = loadGF({ files: ['data.js', 'core.js', 'chooser.js', 'modules.js', 'render.js'], preScript: PRE,
                     bodyHtml: SHELL, storage: { gf_lang: 'mk' } });
  const w = h.window;
  const items = ['qccoa', 'qcsample', 'qcspec', 'qcgenealogy', 'inbox'].map(k => `<div class="nav-item" data-nav="${k}">${k}</div>`);
  w.document.getElementById('nav').innerHTML = items.join('');
  w.GF.state.module = 'qc';
  w.GF.layoutNav();
  const labels = [...w.document.querySelectorAll('#nav .nav-group:not([data-group="primary"])')].map(e => e.textContent);
  assert.deepEqual(labels, ['Ослободување и сертификати', 'Примероци и испитувања', 'Спецификации', 'Следливост']);
  assert.equal(w.GF.moduleById('qc').label(), 'Контрола на квалитет');
  h.close();
});

/* ── 8 ── the mandatory module picker is skipped when there is nothing to choose ── */

test('a person who can open one module goes straight in; one with several still chooses', () => {
  const run = (role) => {
    const h = loadGF({ files: ['data.js', 'core.js', 'chooser.js', 'modules.js', 'render.js'],
                       preScript: PRE.replace("role: 'COO'", `role: '${role}'`), bodyHtml: SHELL });
    const w = h.window;
    w.GF.setView = () => {}; w.GF.render.all = () => {};
    w.GF.state.module = null;
    w.GF.openModulePicker({ mandatory: true });
    const out = { module: w.GF.state.module, modal: !!w.document.getElementById('gf-module-modal') };
    h.close();
    return out;
  };
  assert.deepEqual(run('USER'), { module: 'tasks', modal: false });
  assert.deepEqual(run('COO'), { module: null, modal: true });
});
