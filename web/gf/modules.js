/* modules.js — six broad module groupings, role mappings, and the module
   switcher UI. Loaded right after core.js/chooser.js so render.js, cmdk.js,
   search-view.js, and every _registerFullPageView caller can consult it.
   Roles are BACKEND uppercase tokens (GF.API.user.role) — the same idiom
   every existing guard uses. */
window.GF = window.GF || {};

GF.ALWAYS_FULL_ACCESS_ROLES = new Set(['ADMIN', 'OWNER', 'CEO', 'COO']);
GF.ELEVATED_MODULE_ROLES = ['ADMIN','OWNER','CEO','COO','QA_MGR','QC_MGR','PR_MGR','WH_MGR','SE_MGR','CU_MGR','IR_MGR','MU_MGR','PC_MGR','QP'];

// i18n helper alias — AL is declared in data.js (already loaded).
const _AL = typeof AL === 'function' ? AL : (en) => en;

GF.MODULES = [
  {
    id: 'tasks', icon: 'check',
    label: () => _AL('Task Management', 'Управување со задачи'),
    desc:  () => _AL('Weekly work, boards, timelines, reports', 'Неделна работа, табли, временски рамки, извештаи'),
    roles: null,   // null = every signed-in role
    defaultView: () => (GF.hasDeptHome && GF.hasDeptHome()) ? 'depthome' : 'mywork',
    // `approvals` is a TASK view: acknowledgments, team sign-offs and the
    // "Handoffs to your department" list are addressed to every manager role
    // (PR_MGR is the canonical receiver of a cultivation → production handoff)
    // and to anyone who can be assigned. It used to be keyed under `audit`
    // (QA/QC/QP only), so six of the eight department managers could never
    // open it and the handoff notification bounced them to My Week (review
    // 2026-09-27, R2-FE-01). The view's own guard (role !== 'USER') still
    // keeps it off the operator rail.
    keys: ['depthome','mywork','board','timeline','calendar','myday','team',
           'coord','approvals','dash','report','registers','signoffs','inbox','search','import','intake'],
    // The rail, by what the person is doing (GF.layoutNav): work first, then
    // the manager's own jobs, then records, then capture. Items a role may not
    // open are not there, so an operator sees one short group.
    groups: [
      { id: 'work', label: () => _AL('Work', 'Работа'),
        keys: ['search', 'depthome', 'board', 'timeline', 'calendar'] },   // My Day and My work are in the primary rail
      { id: 'approve', label: () => _AL('Team & approvals', 'Тим и одобрувања'),
        keys: ['approvals', 'coord', 'team'] },
      { id: 'records', label: () => _AL('Reports & records', 'Извештаи и записи'),
        keys: ['report', 'dash'] },
      { id: 'capture', label: () => _AL('Add data', 'Додавање податоци'),
        keys: ['intake', 'import'] },
    ],
  },
  {
    id: 'qc', icon: 'flask',
    label: () => _AL('Quality Control', 'Контрола на квалитет'),
    desc:  () => _AL('Samples, specifications, certificates, traceability', 'Примероци, спецификации, сертификати, следливост'),
    roles: ['QC_MGR', 'QA_MGR', 'QP'],
    defaultView: () => 'qccoa',
    // The QMS builder ('qmsstudio', the DocEngine wizard) is deliberately NOT
    // listed: it is hidden by owner decision (17.12.2026) until it is taken up
    // again. A key that is in no module fails closed (keyVisibleNow), so the
    // rail, the command palette and search never offer it and a stale
    // gf_view of it is bounced. Its view and API stay in the tree.
    keys: ['qccoa','qcregister','qcsample','qclab','qcspec','qcpotency','qcleaves',
           'qccustody','qcecoa','qcoos','qcgenealogy'],
    groups: [
      { id: 'release', label: () => _AL('Release & certificates', 'Ослободување и сертификати'),
        keys: ['qccoa', 'qcregister'] },
      // eCoA intake is where laboratory results come IN: it sits with testing
      { id: 'testing', label: () => _AL('Samples & testing', 'Примероци и испитувања'),
        keys: ['qcsample', 'qcecoa', 'qclab', 'qcleaves', 'qcoos'] },
      { id: 'specs', label: () => _AL('Specifications', 'Спецификации'),
        keys: ['qcspec', 'qcpotency'] },
      { id: 'trace', label: () => _AL('Traceability', 'Следливост'),
        keys: ['qcgenealogy', 'qccustody'] },
    ],
  },
  {
    id: 'cultivation', icon: 'leaf',
    label: () => _AL('Cultivation & Facility', 'Одгледување и капацитет'),
    desc:  () => _AL('Growing, irrigation, rooms, harvest', 'Одгледување, наводнување, соби, жетва'),
    // QA_MGR is here because harvest.py lets QA record a cut to release a
    // pre-harvest-interval block — it is the ONLY role that can — and a
    // module list that hid the harvest view from them made that power
    // unreachable. IR_MGR runs the irrigation view.
    roles: ['CU_MGR', 'PR_MGR', 'IR_MGR', 'WH_MGR', 'MU_MGR', 'QA_MGR'],
    defaultView: () => 'cultivation',
    keys: ['cultivation', 'facility', 'harvest', 'irrigation'],
    // In the order the crop moves: grow, feed, harvest; the rooms apart.
    groups: [
      { id: 'grow', label: () => _AL('Grow & harvest', 'Одгледување и жетва'),
        keys: ['cultivation', 'irrigation', 'harvest'] },
      { id: 'premises', label: () => _AL('Premises', 'Објект'), keys: ['facility'] },
    ],
  },
  {
    id: 'biosecurity', icon: 'shield',
    label: () => _AL('Biosecurity & Waste', 'Биобезбедност и отпад'),
    desc:  () => _AL('Decontamination, destruction', 'Деконтаминација, уништување'),
    // PR_MGR: everything from the harvest onward is production's (owner
    // 2026-09-05; DECISIONS A-2) — waste.py, decon.py and biosecurity.py
    // admit the production manager, for the `dry` rooms it runs. The module
    // gate hid all of it (review 2026-09-27, R2-FE-03 / R2-BC-01).
    roles: ['CU_MGR', 'PR_MGR', 'QA_MGR', 'SE_MGR'],
    defaultView: () => 'decon',
    keys: ['decon', 'waste'],
    groups: [
      { id: 'bio', label: () => _AL('Biosecurity', 'Биобезбедност'), keys: ['decon', 'waste'] },
    ],
  },
  {
    id: 'audit', icon: 'clipboard-check',
    label: () => _AL('Audit & Compliance', 'Ревизија и усогласеност'),
    desc:  () => _AL('Audit trail, readiness', 'Ревизиска трага, подготвеност'),
    roles: ['QA_MGR', 'QC_MGR', 'QP'],
    defaultView: () => 'audit',
    keys: ['audit', 'auditprep'],
    groups: [
      { id: 'audit', label: () => _AL('Audit', 'Ревизија'), keys: ['audit', 'auditprep'] },
    ],
  },
  {
    id: 'analytics', icon: 'bar-chart',
    label: () => _AL('Analytics & Executive', 'Аналитика и извршни'),
    desc:  () => _AL('Reports, workload, executive overview', 'Извештаи, оптовареност, извршен преглед'),
    roles: GF.ELEVATED_MODULE_ROLES.slice(),
    defaultView: () => 'analytics',
    keys: ['analytics', 'execreport', 'decisions', 'workload', 'exec'],
    groups: [
      { id: 'insight', label: () => _AL('Overview & decisions', 'Преглед и одлуки'),
        keys: ['exec', 'analytics', 'workload', 'execreport', 'decisions'] },
    ],
  },
];

// The group every module ends with: the person's own utilities.
GF.NAV_SYSTEM = { id: 'system', label: () => _AL('System', 'Систем'), keys: [] };
// The five places every person needs, shown first in every module (owner, 2026-12-19).
GF.NAV_PRIMARY = { id: 'primary', label: () => _AL('Your week', 'Твојата недела'),
  keys: ['myday', 'mywork', 'registers', 'signoffs', 'inbox'] };

// key → owning module id lookup, built once at load.
GF.MODULE_OF_KEY = (() => {
  const m = {};
  GF.MODULES.forEach(mod => mod.keys.forEach(k => { m[k] = mod.id; }));
  return m;
})();

/* GF.layoutNav — the rail's order, from the module's own `groups`.
   The views put themselves into the rail one by one (_registerFullPageView
   inserts before an anchor), which left the order to script load order and
   gave every module the label of whichever group sat above it ("Floor" over
   Audit, "QMS Studio" over eleven QC screens, nine unrelated items under
   "Management"). After the whole patch chain has run, this takes the items
   that are in the rail and lays them out as the module declares: its groups
   in order, then System. An item no group claims is not dropped; it goes
   under "More", and a unit test keeps that group empty. */
GF.layoutNav = () => {
  const nav = GF.$ && GF.$('nav'); if (!nav) return;
  const mod = GF.moduleById((GF.state && GF.state.module) || 'tasks');
  if (!mod || !mod.groups) return;
  const have = {};
  nav.querySelectorAll('.nav-item[data-nav]').forEach(el => { have[el.dataset.nav] = el; });
  const placed = new Set(), frag = document.createDocumentFragment();
  const emit = (label, keys, gid) => {
    const els = keys.map(k => have[k]).filter(el => el && !placed.has(el));
    if (!els.length) return;
    const g = document.createElement('div');
    g.className = 'nav-group'; g.textContent = label; if (gid) g.dataset.group = gid;
    frag.appendChild(g);
    els.forEach(el => { placed.add(el); frag.appendChild(el); });
  };
  emit(GF.NAV_PRIMARY.label(), GF.NAV_PRIMARY.keys, 'primary');
  // a rule closes the primary block; the module's own areas follow under its name
  const mname = document.createElement('div'); mname.className = 'nav-module'; mname.textContent = mod.label ? mod.label() : '';
  if (frag.childNodes.length) frag.appendChild(mname);
  mod.groups.forEach(g => emit(g.label(), g.keys));
  emit(GF.NAV_SYSTEM.label(), GF.NAV_SYSTEM.keys);
  emit(_AL('More', 'Останато'), Object.keys(have));
  nav.replaceChildren(frag);
};

// i18n nav label key for each view key (used by cmdk.js / search-view.js).
GF.VIEW_LABEL_KEY = {
  depthome:'dept_home', mywork:'my_week', board:'board', timeline:'timeline',
  calendar:'calendar', myday:'my_day', team:'team', coord:'coordination',
  dash:'dashboard', report:'report', inbox:'inbox', search:'search',
  import:'import', intake:'intake', registers:'registers', signoffs:'signoffs', decisions:'decisions',
  qccoa:'coa', qcregister:'register', qcsample:'qc_sample', qclab:'qc_lab',
  qcspec:'qc_spec', qcpotency:'potency', qcleaves:'qc_leaves',
  qccustody:'custody', qcecoa:'ecoa', qcoos:'oos', qcgenealogy:'genealogy',
  qmsstudio:'qms_studio',
  cultivation:'cultivation', facility:'facility', harvest:'harvest', irrigation:'irrigation',
  decon:'decon', waste:'waste',
  audit:'audit', auditprep:'audit_prep', approvals:'approvals',
  analytics:'analytics', execreport:'exec_report', workload:'workload', exec:'exec_overview',
};

GF.moduleForKey  = (key) => GF.MODULE_OF_KEY[key] || null;
GF.moduleById    = (id)  => GF.MODULES.find(m => m.id === id) || null;

GF.moduleAccessibleFor = (moduleId, role) => {
  const mod = GF.moduleById(moduleId);
  if (!mod) return false;
  if (mod.roles === null) return true;
  if (GF.ALWAYS_FULL_ACCESS_ROLES.has(role)) return true;
  return mod.roles.includes(role);
};

GF.accessibleModules = (role) => {
  role = role || ((GF.API && GF.API.user) ? GF.API.user.role : 'USER') || 'USER';
  return GF.MODULES.filter(m => GF.moduleAccessibleFor(m.id, role));
};

// Is the given nav key visible for the current role AND active module?
GF.keyVisibleNow = (key) => {
  const role = (GF.API && GF.API.user && GF.API.user.role) || 'USER';
  const modId = GF.moduleForKey(key);
  // An unclassified key fails CLOSED: a nav key missing from GF.MODULE_OF_KEY
  // is a gap in the module registry, not proof the key belongs everywhere —
  // it must stay invisible until someone deliberately classifies it, not
  // silently appear in every module by default.
  if (!modId) return false;
  if (!GF.moduleAccessibleFor(modId, role)) return false;
  if (GF.NAV_PRIMARY.keys.indexOf(key) >= 0) return true;   // the primary rail shows in every module
  const active = GF.state && GF.state.module || 'tasks';
  return active === modId;
};

// ── Persistence ──
// GF.state is set up by core.js before this file loads.
if (GF.state) GF.state.module = localStorage.getItem('gf_module') || null;

GF.setModule = (id, opts) => {
  const mod = GF.moduleById(id);
  if (!mod) return;
  if (GF.state) GF.state.module = id;
  try { localStorage.setItem('gf_module', id); } catch (e) {}
  if (!(opts && opts.keepView)) {
    const first = mod.defaultView ? mod.defaultView() : mod.keys[0];
    if (first && GF.setView) GF.setView(first);
    else if (GF.render && GF.render.all) GF.render.all();
  } else if (GF.render && GF.render.all) {
    GF.render.all();
  }
  GF.syncModuleBtn && GF.syncModuleBtn();
};

// Update the header module icon button to reflect the active module.
GF.syncModuleBtn = () => {
  const btn = GF.$('module-btn'); if (!btn) return;
  const mod = GF.moduleById((GF.state && GF.state.module) || 'tasks');
  if (!mod) return;
  btn.innerHTML = GF.icon(mod.icon, 'icon');
  btn.title = mod.label();
};

// ── Module picker modal ──
GF.openModulePicker = (opts) => {
  opts = opts || {};
  const role = (GF.API && GF.API.user && GF.API.user.role) || 'USER';
  const mods = GF.accessibleModules(role);
  const cur = (GF.state && GF.state.module) || null;
  // A mandatory choice between one thing is not a choice: a person who can
  // open a single module (an operator: Task Management) goes straight in.
  if (opts.mandatory && mods.length === 1) { GF.setModule(mods[0].id, { keepView: true }); return; }
  let el = GF.$('gf-module-modal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gf-module-modal';
    el.className = 'overlay';
    document.body.appendChild(el);
  }
  if (opts.mandatory) el.setAttribute('data-mandatory', '1');
  else el.removeAttribute('data-mandatory');

  const tile = (m) => `
    <button class="module-chip${m.id === cur ? ' on' : ''}" onclick="GF.pickModule('${m.id}')">
      ${GF.icon(m.icon, 'icon module-chip-ic')}
      <span class="module-chip-nm">${GF.esc(m.label())}</span>
      <span class="module-chip-desc">${GF.esc(m.desc())}</span>
      ${m.id === cur ? GF.icon('check', 'icon module-chip-ck') : ''}
    </button>`;

  const closeBtn = opts.mandatory ? '' :
    `<button class="btn-ghost" onclick="GF.closeModal('gf-module-modal')">${GF.icon('x')}</button>`;

  el.innerHTML = `
    <div class="modal" style="max-width:640px">
      <div class="modal-head">
        <h3>${_AL('Choose a module', 'Изберете модул')}</h3>
        ${closeBtn}
      </div>
      <div class="modal-body">
        <div class="module-grid">${mods.map(tile).join('')}</div>
      </div>
    </div>`;
  GF.openModal('gf-module-modal');
};

GF.pickModule = (id) => {
  GF.setModule(id);
  GF.closeModal('gf-module-modal');
};
