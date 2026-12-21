/* dept-templates.js — per-department task-field templates, one-tap presets,
   and department-home panel configs. Keyed by backend department CODE
   (integrate.js maps /departments rows into GF.DEPTS incl. `code`; the
   standalone data.js DEPTS carry no codes, so everything here degrades to a
   silent no-op). Values land in the task's `attributes` jsonb (tasks 0011) —
   the backend validates shape only, so adding a field here never needs a
   migration. Loads after core.js (uses GF.ICONS/GF.state), before render/main.

   Field spec: { key, en, mk, type: 'text'|'number'|'select', ph?, unit?,
                 chip?, opts?: [{v, en, mk}] } — `chip` fields render on cards.
   Preset spec: { en, mk, attrs?, type? } — one-tap suggestions in the add
   modal + dept home; titles are stored bilingual ("МК | EN") up front so the
   save path's AI translation short-circuits.
   Home spec:  [{ kind:'group', attr } | { kind:'queue', key } |
                { kind:'types', types:[] } | { kind:'inout', attr }] with
   bilingual panel labels; consumed by depthome-view.js. */
window.GF = window.GF || {};

// Icon for the department-home nav row (core.js's GF.ICONS is loaded by now).
GF.ICONS.home = 'M4 9.5L10 4l6 5.5M5.5 8.2V16h9V8.2M8.5 16v-4h3v4';

GF.DEPT_TEMPLATES = {
  cultivation: {
    fields: [
      { key: 'room', en: 'Room', mk: 'Просторија', type: 'text', ph: 'GR-2', chip: true },
      { key: 'strain', en: 'Strain', mk: 'Сорта', type: 'text', ph: 'Kalorist', chip: true },
      { key: 'plant_count', en: 'Plant count', mk: 'Број растенија', type: 'number', unit: 'pl', chip: true },
    ],
    presets: [
      { en: 'Watering', mk: 'Наводнување' },
      { en: 'Defoliation', mk: 'Дефолијација' },
      { en: 'IPM check', mk: 'ИПМ преглед' },
      { en: 'Transplanting', mk: 'Пресадување' },
    ],
    home: [
      { kind: 'group', attr: 'room', en: 'By room', mk: 'По просторија' },
      { kind: 'queue', key: 'handoff_ready', en: 'Ready for handoff', mk: 'Подготвени за предавање' },
    ],
  },
  production: {
    fields: [
      { key: 'batch_ref', en: 'Batch', mk: 'Серија', type: 'batch', ph: 'GP072501', chip: true },
      { key: 'process_step', en: 'Process step', mk: 'Процесен чекор', type: 'select', chip: true,
        opts: [{ v: 'drying', en: 'Drying', mk: 'Сушење' }, { v: 'trimming', en: 'Trimming', mk: 'Тримување' },
               { v: 'extraction', en: 'Extraction', mk: 'Екстракција' }, { v: 'packaging', en: 'Packaging', mk: 'Пакување' }] },
    ],
    presets: [
      { en: 'Drying room check', mk: 'Проверка на сушара', attrs: { process_step: 'drying' } },
      { en: 'Trimming', mk: 'Тримување', attrs: { process_step: 'trimming' } },
      { en: 'Packaging run', mk: 'Пакување', attrs: { process_step: 'packaging' } },
    ],
    home: [{ kind: 'group', attr: 'batch_ref', en: 'By batch', mk: 'По серија' }],
  },
  irrigation: {
    fields: [
      { key: 'room', en: 'Room', mk: 'Просторија', type: 'text', ph: 'GR-2', chip: true },
      { key: 'method', en: 'Method', mk: 'Метод', type: 'select', chip: true,
        opts: [{ v: 'drip', en: 'Drip', mk: 'Капково' }, { v: 'hand', en: 'Hand', mk: 'Рачно' },
               { v: 'flood', en: 'Flood / ebb', mk: 'Поплавно' }, { v: 'boom', en: 'Boom', mk: 'Прскалка' }] },
      { key: 'feed_ec', en: 'Feed EC', mk: 'EC храна', type: 'number', unit: 'mS' },
      { key: 'feed_ph', en: 'Feed pH', mk: 'pH храна', type: 'number' },
    ],
    presets: [
      { en: 'Fertigation run', mk: 'Фертигација' },
      { en: 'EC / pH check', mk: 'Проверка EC / pH' },
      { en: 'Reservoir change', mk: 'Промена на резервоар' },
      { en: 'Line flush', mk: 'Промивање на линии' },
    ],
    home: [{ kind: 'group', attr: 'room', en: 'By room', mk: 'По просторија' }],
  },
  qc: {
    fields: [
      { key: 'sample_ref', en: 'Sample', mk: 'Примерок', type: 'text', ph: 'S-0412', chip: true },
      { key: 'inspection_type', en: 'Inspection', mk: 'Инспекција', type: 'select', chip: true,
        opts: [{ v: 'lab', en: 'Lab', mk: 'Лабораторија' }, { v: 'incoming', en: 'Incoming', mk: 'Влезна' },
               { v: 'in_process', en: 'In-process', mk: 'Процесна' }, { v: 'final', en: 'Final', mk: 'Финална' },
               { v: 'environmental', en: 'Environmental', mk: 'Амбиентална' }] },
      { key: 'batch_ref', en: 'Batch', mk: 'Серија', type: 'batch', ph: 'GP072501' },
      // QCSOP 001's five-phase lab-testing lifecycle and QCSOP 019's OOx
      // deviation flag, exactly as the design's task-create-qc.html offers
      // them at creation. Both are template ATTRS (the informational layer —
      // WWF tracks that the work happened, it is not the SFR/register), so
      // the card chips and dept-home grouping get them for free.
      { key: 'lifecycle_phase', en: 'Lifecycle phase', mk: 'Фаза', type: 'select', chip: true,
        opts: [{ v: 'rqs', en: '1 · RQS', mk: '1 · RQS' }, { v: 'sfr', en: '2 · SFR', mk: '2 · SFR' },
               { v: 'str', en: '3 · STR', mk: '3 · STR' }, { v: 'ari', en: '4 · ARI', mk: '4 · ARI' },
               { v: 'closure', en: '5 · Closure', mk: '5 · Затворање' }] },
      { key: 'oox_flag', en: 'Deviation (OOx)', mk: 'Отстапување (OOx)', type: 'select', chip: true,
        opts: [{ v: 'oos', en: 'OOS', mk: 'OOS' }, { v: 'oot', en: 'OOT', mk: 'OOT' },
               { v: 'ooe', en: 'OOE', mk: 'OOE' }, { v: 'ooc', en: 'OOC', mk: 'OOC' }] },
    ],
    presets: [
      { en: 'Sampling', mk: 'Земање примероци' },
      { en: 'Lab analysis', mk: 'Лабораториска анализа', attrs: { inspection_type: 'lab' }, type: 'lab' },
      { en: 'Environmental monitoring', mk: 'Мониторинг на средина', attrs: { inspection_type: 'environmental' } },
    ],
    home: [
      { kind: 'queue', key: 'due_week', en: 'Due this week', mk: 'Рок оваа недела' },
      { kind: 'queue', key: 'in_review', en: 'In review', mk: 'На преглед' },
    ],
  },
  quality_assurance: {
    fields: [
      { key: 'doc_ref', en: 'Document', mk: 'Документ', type: 'text', ph: 'SOP-012', chip: true },
      { key: 'capa_ref', en: 'CAPA', mk: 'CAPA', type: 'text', ph: 'CAPA-07', chip: true },
    ],
    presets: [
      { en: 'SOP review', mk: 'Преглед на СОП', type: 'sop' },
      { en: 'CAPA follow-up', mk: 'Следење CAPA', type: 'capa' },
      { en: 'Document control', mk: 'Контрола на документи', type: 'document' },
    ],
    home: [
      { kind: 'types', types: ['capa', 'sop', 'document'], en: 'CAPA / SOP / Documents', mk: 'CAPA / СОП / Документи' },
      { kind: 'queue', key: 'in_review', en: 'Review queue', mk: 'Ред за преглед' },
    ],
  },
  logistics: {
    fields: [
      { key: 'flow', en: 'Flow', mk: 'Тек', type: 'select', chip: true,
        opts: [{ v: 'in', en: 'Inbound', mk: 'Влез' }, { v: 'out', en: 'Outbound', mk: 'Излез' }] },
      { key: 'batch_ref', en: 'Batch', mk: 'Серија', type: 'batch', ph: 'GP072501', chip: true },
    ],
    presets: [
      { en: 'Goods receipt', mk: 'Прием на стока', attrs: { flow: 'in' } },
      { en: 'Dispatch', mk: 'Испорака', attrs: { flow: 'out' } },
      { en: 'Stock count', mk: 'Попис' },
    ],
    home: [{ kind: 'inout', attr: 'flow', en: 'Inbound / Outbound', mk: 'Влез / Излез' }],
  },
  security: {
    fields: [
      { key: 'area', en: 'Area', mk: 'Подрачје', type: 'text', ph: 'Perimeter', chip: true },
      { key: 'incident_type', en: 'Type', mk: 'Тип', type: 'select', chip: true,
        opts: [{ v: 'patrol', en: 'Patrol', mk: 'Патрола' }, { v: 'incident', en: 'Incident', mk: 'Инцидент' },
               { v: 'access', en: 'Access', mk: 'Пристап' }, { v: 'cctv', en: 'CCTV', mk: 'Видео надзор' }] },
    ],
    presets: [
      { en: 'Perimeter patrol', mk: 'Патрола на периметар', attrs: { incident_type: 'patrol' } },
      { en: 'CCTV review', mk: 'Преглед на видео надзор', attrs: { incident_type: 'cctv' } },
      { en: 'Access audit', mk: 'Ревизија на пристап', attrs: { incident_type: 'access' } },
    ],
    home: [
      { kind: 'group', attr: 'area', en: 'By area', mk: 'По подрачје' },
      { kind: 'queue', key: 'incidents', en: 'Incidents', mk: 'Инциденти' },
    ],
  },
  tooling: {
    fields: [
      { key: 'equipment_ref', en: 'Equipment', mk: 'Опрема', type: 'text', ph: 'HVAC-03', chip: true },
      { key: 'maintenance_type', en: 'Maintenance', mk: 'Одржување', type: 'select', chip: true,
        opts: [{ v: 'preventive', en: 'Preventive', mk: 'Превентивно' }, { v: 'corrective', en: 'Corrective', mk: 'Корективно' },
               { v: 'calibration', en: 'Calibration', mk: 'Калибрација' }, { v: 'inspection', en: 'Inspection', mk: 'Инспекција' }] },
    ],
    presets: [
      { en: 'Preventive maintenance', mk: 'Превентивно одржување', attrs: { maintenance_type: 'preventive' } },
      { en: 'Calibration', mk: 'Калибрација', attrs: { maintenance_type: 'calibration' } },
      { en: 'Repair', mk: 'Поправка', attrs: { maintenance_type: 'corrective' } },
    ],
    home: [
      { kind: 'group', attr: 'equipment_ref', en: 'By equipment', mk: 'По опрема' },
      { kind: 'queue', key: 'stuck', en: 'Stuck / blocked', mk: 'Блокирани' },
    ],
  },
};

GF.deptCode = (deptId) => (GF.DEPTS.find(d => d.id === deptId) || {}).code || null;
// A sub-department without a template of its own (Cloning, Nursery) uses its
// parent's — the clone room is cultivation work, filed with cultivation's
// fields and presets. Bounded walk: a parent_id cycle terminates.
GF.deptTemplate = (deptId) => {
  let d = (GF.DEPTS || []).find(x => x.id === deptId);
  for (let hops = 0; d && hops < 8; hops++) {
    const tpl = GF.DEPT_TEMPLATES[d.code];
    if (tpl) return tpl;
    d = d.parent_id ? (GF.DEPTS || []).find(x => x.id === d.parent_id) : null;
  }
  return null;
};
GF.tplLabel = (o) => (GF.state.lang === 'mk' ? (o.mk || o.en) : o.en);

// The signed-in user's own department (null for cross-org roles: Owner/CEO/
// COO/QP and ADMIN). Drives the dept-home nav row + role landing default; a
// department WITHOUT a template still gets the generic home layout.
GF.myDeptId = () => (GF.API && GF.API.user && GF.API.user.department_id)
  || (GF.PEOPLE[GF.state.user] || {}).dept || null;
GF.hasDeptHome = () => !!GF.myDeptId();

// ── Add/Edit-modal department fields ────────────────────────────────────
// Rendered into #add-dept-fields; re-rendered whenever the dept select
// changes. `current` (edit mode) prefills; unknown current keys are kept by
// collectDeptAttrs so a template change never silently drops captured data.
// Where a task is finished (review 2026-12-20): a task that is done by filling a register, signing
// the week's report or writing the report carries attributes.step, and "Do this next" on Home opens
// that screen instead of only offering Mark done. Shown for every department, template or not.
GF.TASK_STEPS = ['registers', 'signoffs', 'report'];
GF.stepField = (current) => {
  const AL2 = (en, mk) => GF.state.lang === 'mk' ? mk : en;
  const v = (current || {}).step || '';
  if (!GF.chipField) return '';
  return `<div class="field af-field" id="attr-step-wrap"><label>${AL2('Finished in', 'Се завршува во')}</label>${GF.chipField('attr-f-step', {
    value: GF.TASK_STEPS.indexOf(v) >= 0 ? v : '', title: AL2('Finished in', 'Се завршува во'),
    options: [{ v: '', label: AL2('Just mark done', 'Само означи') }, { v: 'registers', label: AL2('Registers', 'Регистри') },
      { v: 'signoffs', label: AL2('Sign-off', 'Потпишување') }, { v: 'report', label: AL2('Weekly report', 'Неделен извештај') }],
  })}</div>`;
};
GF.renderDeptFields = (deptId, current) => {
  const tpl = GF.deptTemplate(deptId);
  if (!tpl || !tpl.fields.length) { const sf = GF.stepField(current); return sf ? `<div class="af-block"><div class="dept-fields">${sf}</div></div>` : ''; }
  const cur = current || {};
  const input = (f) => {
    const v = cur[f.key] != null ? String(cur[f.key]) : '';
    if (f.type === 'select') {
      // Small option sets render as the design's INLINE chip group — every
      // option visible, one tap (task-create-*.html shows type, tier, phase
      // and OOX exactly this way). Larger sets keep the searchable popup.
      // Both keep the hidden-input `GF.$('attr-f-…').value` contract for
      // collectDeptAttrs / applyPreset / openEdit.
      if (f.opts.length <= 6) {
        return GF.chipField(`attr-f-${f.key}`, {
          value: v, title: GF.tplLabel(f),
          options: f.opts.map(o => ({ v: o.v, label: GF.tplLabel(o) })),
          onPick: () => GF.renderAddPreview && GF.renderAddPreview(),
        });
      }
      return GF.selectField(`attr-f-${f.key}`, {
        value: v, title: GF.tplLabel(f), placeholder: '—',
        options: [{ v: '', label: '—' }].concat(f.opts.map(o => ({ v: o.v, label: GF.tplLabel(o) }))),
        onPick: () => GF.renderAddPreview && GF.renderAddPreview(),
      });
    }
    // A batch reference is the facility's batch code (<cultivar><MMYY><nn>,
    // GP072501): the strain chooser + constant-head field the QC forms use
    // (codefield.js, INS-12), not free text with an invented placeholder
    // (review 2026-09-27, FE-11 / R2-FE-18). The strain list arrives once
    // per session; a form rendered before it lands gets its options patched.
    if (f.type === 'batch' && GF.batchCodeField) {
      const id = `attr-f-${f.key}`;
      const cvs = GF.batchCodeCultivars ? GF.batchCodeCultivars((list) => GF.batchCodeRefill && GF.batchCodeRefill(id, list)) : [];
      return GF.batchCodeField(id, { cultivars: cvs, value: v, placeholder: f.ph || '', cls: 'attr-batch',
        selCls: 'attr-batch-cv', selPlaceholder: AL('strain', 'сорта'), selTitle: AL('Strain', 'Сорта'),
        oninput: 'GF.renderAddPreview&&GF.renderAddPreview()' });
    }
    const t = f.type === 'number' ? 'number' : 'text';
    return `<input id="attr-f-${f.key}" data-attr="${f.key}" data-type="${f.type}" type="${t}"`
      + ` value="${GF.esc(v)}" placeholder="${GF.esc(f.ph || '')}"${f.type === 'number' ? ' min="0" step="1"' : ''}`
      + ` oninput="GF.renderAddPreview&&GF.renderAddPreview()">`;
  };
  // Dept-tinted "fields well" (the mockup's af-modal .af-block): the accent
  // comes from --dept-acc, set on the modal by GF._addAccent.
  const dn = GF.depName(deptId);
  return `<div class="af-block">
    <div class="af-block-hd"><span class="dot"></span>${GF.esc(dn)} ${GF.state.lang === 'mk' ? 'полиња · опционални метаподатоци' : 'fields · optional metadata'}</div>
    <div class="dept-fields">${tpl.fields.map(f => `
    <div class="field af-field"><label>${GF.esc(GF.tplLabel(f))}${f.unit ? ` <span class="lbl-hint">(${GF.esc(f.unit)})</span>` : ''}</label>${input(f)}</div>`).join('')}${GF.stepField(cur)}</div></div>`;
};

// Tint the add modal with the chosen department's color (drives the af-block
// well + header dot via --dept-acc) and refresh the live preview.
GF._addAccent = (deptId) => {
  const modal = document.querySelector('#add-modal .modal');
  const color = (GF.dep(deptId) || {}).color || '';
  if (modal) { if (color) modal.style.setProperty('--dept-acc', color); else modal.style.removeProperty('--dept-acc'); }
  if (GF.renderAddPreview) GF.renderAddPreview();
};

// Live preview under the form (mockup af-modal): shows how the dept-field
// values become attribute chips and the comma tags become #tag chips, using
// the SAME chip renderers the board cards use — so what you see is what the
// card will look like.
GF.renderAddPreview = () => {
  const host = GF.$('add-preview'); if (!host) return;
  const deptId = GF.$('add-dept') ? GF.$('add-dept').value : null;
  const title = (GF.$('add-title') && GF.$('add-title').value || '').trim();
  const attrs = GF.collectDeptAttrs ? GF.collectDeptAttrs(deptId, {}) : {};
  const tags = (GF.$('add-tags') && GF.$('add-tags').value || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  const chips = (GF.attrChips ? GF.attrChips({ attrs, dept: deptId }) : '')
    + tags.map(tg => `<span class="tag-chip">#${GF.esc(tg)}</span>`).join('');
  if (!title && !chips) { host.innerHTML = ''; return; }
  const d = GF.dep(deptId) || {};
  host.innerHTML = `
    <div class="af-prev-lbl">${GF.state.lang === 'mk' ? 'Преглед' : 'Preview'}</div>
    <div class="af-prev-card">
      <div class="af-prev-title">${GF.esc(title || '…')}</div>
      <div class="af-prev-meta"><span class="dn" style="color:${d.color || 'var(--primary)'}">${GF.esc(GF.depAbbr(deptId))}</span>${chips}</div>
    </div>`;
};

GF.refreshDeptFields = (deptId, current, showPresets) => {
  const host = GF.$('add-dept-fields');
  if (!host) return;
  host.innerHTML = GF.renderDeptFields(deptId, current);
  const pr = GF.$('add-preset-row');
  if (pr) {
    const tpl = GF.deptTemplate(deptId);
    const show = !!(showPresets && tpl && tpl.presets && tpl.presets.length);
    pr.style.display = show ? '' : 'none';
    pr.innerHTML = show ? `<label>${GF.state.lang === 'mk' ? 'Брзо додавање' : 'Quick add'}</label>
      <div class="chips">${tpl.presets.map((p, i) =>
        `<span class="chip-opt preset-chip" onclick="GF.applyPreset(${i})">${GF.esc(GF.tplLabel(p))}</span>`).join('')}</div>` : '';
  }
  if (GF.renderAddPreview) GF.renderAddPreview();
};

// One-tap preset: bilingual title ("МК | EN" — the save path's translator
// short-circuits on ' | '), template attrs, and task type when given.
GF.applyPreset = (i) => {
  const deptId = GF.$('add-dept') && GF.$('add-dept').value;
  const tpl = GF.deptTemplate(deptId);
  const p = tpl && tpl.presets && tpl.presets[i];
  if (!p) return;
  const title = GF.$('add-title');
  // Only fill the title when it is still empty/whitespace-only — a Quick-add
  // tap must never silently discard a title the user already typed. (This
  // file has no confirm()/toast precedent for this kind of choice, so a
  // silent skip — the field is simply left as the user left it — is the
  // simplest option, and the attrs/type below still get applied either way.)
  if (title && !title.value.trim()) { title.value = `${p.mk} | ${p.en}`; title.focus(); }
  if (p.type && GF.$('add-type')) { GF.$('add-type').value = p.type; if (GF.syncSelect) GF.syncSelect('add-type'); }
  Object.entries(p.attrs || {}).forEach(([k, v]) => {
    const el = GF.$('attr-f-' + k); if (el) { el.value = String(v); if (GF.syncSelect) GF.syncSelect('attr-f-' + k); }
  });
  if (GF.renderAddPreview) GF.renderAddPreview();
};

// Read the rendered field inputs → attributes object. Starts from `base`
// (edit mode: the task's existing attributes) so keys OUTSIDE the current
// template — e.g. captured/imported metadata — survive the whole-object
// PATCH; a template field cleared to '' removes its key.
GF.collectDeptAttrs = (deptId, base) => {
  const out = Object.assign({}, base || {});
  const stepEl = GF.$('attr-f-step');
  if (stepEl) { const sv = (stepEl.value || '').trim(); if (GF.TASK_STEPS.indexOf(sv) >= 0) out.step = sv; else delete out.step; }
  const tpl = GF.deptTemplate(deptId);
  if (tpl) {
    tpl.fields.forEach(f => {
      const el = GF.$('attr-f-' + f.key);
      if (!el) return;
      const raw = (el.value || '').trim();
      if (!raw) { delete out[f.key]; return; }
      if (f.type === 'number') {
        // The browser's own <input type="number"> sanitization (renderDeptFields
        // emits type="number") already blocks most garbage before .value is
        // ever read here — but it accepts anything that PARSES as a number
        // syntactically, including "1e400", which overflows to Infinity. The
        // old `Number.isFinite(...) ? Number(raw) : raw` fallback silently
        // wrote that raw STRING into a JSONB column later code treats as a
        // Number (sums, chip formatting, comparisons) — no coercion, no
        // rejection. Reject it outright instead (same idiom as harvest-view.js's
        // ipmSave: parseFloat + Number.isFinite, toast, drop the value).
        const n = parseFloat(raw);
        if (!Number.isFinite(n)) {
          GF.toast(AL(`"${f.en}" must be a valid number`, `„${f.mk}“ мора да биде важечки број`), 'error');
          delete out[f.key];
          return;
        }
        out[f.key] = n;
        return;
      }
      out[f.key] = raw;
    });
  }
  return out;
};

// Card meta chips for a task's attributes — `chip:true` template fields (or,
// with no template, the first few raw keys). Attribute chips are filled soft
// chips with a mono value, visually distinct from #tag outline chips.
/* The label/value pairs behind a task's attribute chips, as DATA — one
   source of truth for every chip renderer. attrChips (below) draws the
   classic .attr-chip; depthome's .mw-tcard draws the design system's
   .mw-attr from the same pairs, so the two can never disagree about WHICH
   attributes a card shows. */
GF.attrChipData = (t) => {
  const attrs = t && t.attrs;
  if (!attrs || typeof attrs !== 'object') return [];
  const tpl = GF.deptTemplate(t.dept);
  let entries;
  if (tpl) {
    entries = tpl.fields.filter(f => f.chip && attrs[f.key] != null && attrs[f.key] !== '')
      .map(f => {
        let v = attrs[f.key];
        if (f.type === 'select' && f.opts) { const o = f.opts.find(o => o.v === v); if (o) v = GF.tplLabel(o); }
        return { label: GF.tplLabel(f), val: `${v}${f.unit ? ' ' + f.unit : ''}` };
      });
  } else {
    entries = Object.entries(attrs).slice(0, 3).map(([k, v]) => ({ label: k, val: String(v) }));
  }
  return entries.slice(0, 4).map(e => ({ label: e.label, val: String(e.val).slice(0, 24) }));
};

GF.attrChips = (t) => GF.attrChipData(t).map(e =>
  `<span class="attr-chip" title="${GF.esc(e.label)}">${GF.esc(e.val)}</span>`).join('');
