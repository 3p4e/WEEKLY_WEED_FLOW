/* ══════════════════════════════════════════════════════════════════════
   Department registers — Phase 3 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

   The weekly registers each department workbook keeps (QC samples and tests,
   QP batch certification, Fertigation NetaJet logs, Warehouse receipts…), as
   defined by the workbooks themselves (backend app/data/workbook_sections.json)
   and stored per department and ISO week in WWF (GET /registers/{dept}/{week}).

   One table per section, fields in the workbook's order and types (text,
   textarea, date, number with its limits, select with its options, a
   suggestion list). Rows save on change. A field the workbook marks as a
   decision is flagged: a person decides it, the assistant never fills it.
   A week whose report is locked is the submitted record and is read-only.

   Same AL() + GF.WWF._registerFullPageView() pattern as the other views.
   ════════════════════════════════════════════════════════════════════ */
(function () {
const ELEVATED = ['ADMIN', 'OWNER', 'CEO', 'COO', 'QA_MGR', 'QC_MGR', 'PR_MGR', 'WH_MGR', 'SE_MGR',
                  'CU_MGR', 'IR_MGR', 'MU_MGR', 'PC_MGR', 'QP'];
const st = GF.WWF._reg = GF.WWF._reg || { dept: null, week: null, data: null, depts: null, err: null, busy: false,
                                         mode: 'weekly', year: null, calc: null };
// Phase 5: the year documents of the workbooks, next to the weekly registers.
const MODES = [
  { m: 'weekly', en: 'Week', mk: 'Недела' },
  { m: 'annual', en: 'Annual report', mk: 'Годишен извештај' },
  { m: 'ops', en: 'Operational report', mk: 'Оперативен извештај' },
  { m: 'plan', en: 'Plan, roadmap, budget', mk: 'План, патоказ, буџет', next: true },
  { m: 'cplan', en: 'Cultivation plan', mk: 'План за одгледување', only: 'cultivation' },
  { m: 'dplan', en: 'Drying and processing plan', mk: 'План за сушење и обработка', only: 'production' },
];
const deptCode = () => { const x = (st.depts || []).find(d => d.department_id === st.dept); return x ? x.code : ''; };
GF.WWF._regPeriod = () => st.mode === 'weekly' ? st.week : String(st.year);
GF.WWF.regPickMode = (m) => { st.mode = m; st.data = null; st.calc = null; GF.WWF.regLoad(); };
GF.WWF.regShiftYear = (d) => { st.year = (st.year || new Date(GF.facilityToday()).getFullYear()) + d; st.data = null; st.calc = null; GF.WWF.regLoad(); };

// 'Македонски | English' -> the half for the current language
const bi = (s) => {
  if (typeof s !== 'string') return '';
  const i = s.indexOf(' | ');
  if (i < 0) return s;
  return GF.state.lang === 'mk' ? s.slice(0, i) : s.slice(i + 3);
};

// The ISO week the current R14 report window is numbered by: Mon–Fri is its
// own ISO week; Saturday and Sunday already belong to the NEXT Friday's report.
GF.WWF.regCurrentWeek = () => {
  const d = new Date(GF.facilityToday() + 'T12:00:00');
  const dow = d.getDay();                          // Sun=0 … Sat=6
  if (dow === 6) d.setDate(d.getDate() + 2);       // Sat -> next Monday
  if (dow === 0) d.setDate(d.getDate() + 1);       // Sun -> next Monday
  return GF.WWF.regWeekKey(d);
};
GF.WWF.regWeekKey = (d) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil((((t - Date.UTC(y, 0, 1)) / 864e5) + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
};
GF.WWF.regShiftWeek = (delta) => {
  const [y, w] = (st.week || GF.WWF.regCurrentWeek()).split('-W').map(Number);
  const j4 = new Date(Date.UTC(y, 0, 4));
  const mon = new Date(j4);
  mon.setUTCDate(j4.getUTCDate() - ((j4.getUTCDay() || 7) - 1) + (w - 1 + delta) * 7);
  st.week = GF.WWF.regWeekKey(new Date(mon.getUTCFullYear(), mon.getUTCMonth(), mon.getUTCDate()));
  GF.WWF.regLoad();
};

GF.WWF.regLoad = async () => {
  st.busy = true; st.err = null;
  try {
    if (!st.depts) {
      const cat = await GF.API._req('GET', '/workbook/departments');
      const me = GF.API.user || {};
      st.depts = cat.filter(d => d.department_id);
      if (me.department_id && st.depts.some(d => d.department_id === me.department_id)) {
        st.dept = st.dept || me.department_id;
      }
      st.dept = st.dept || (st.depts[0] && st.depts[0].department_id) || null;
    }
    st.week = st.week || GF.WWF.regCurrentWeek();
    st.year = st.year || Number(GF.facilityToday().slice(0, 4));
    const period = GF.WWF._regPeriod();
    st.data = st.dept ? await GF.API._req('GET', `/registers/${st.dept}/${period}?mode=${st.mode}`) : null;
    st.calc = st.dept && st.mode !== 'weekly'
      ? await GF.API._req('GET', `/registers/${st.dept}/${st.year}/calculated`).catch(() => null) : null;
    const weekPlan = st.mode === 'weekly' && st.data && st.data.sections.some(s => ['cp_week', 'dp_week'].includes((s.definition || {}).auto));
    st.planWeek = weekPlan ? await GF.API._req('GET', `/registers/${st.dept}/${st.week}/plan-week`).catch(() => null) : null;
    // Linked sections follow their records without anyone pressing a button: once per department and
    // week opened, the week is refreshed from the system, and read again only if something changed.
    const key = `${st.dept}|${st.week}`;
    if (st.mode === 'weekly' && st.data && !st.data.locked && Object.keys(st.data.links || {}).length && st.synced !== key) {
      st.synced = key;
      const r = await GF.API._req('POST', `/registers/${st.dept}/${st.week}/fill/system`).catch(() => null);
      const n = Object.values((r || {}).sections || {}).reduce((a, x) => a + x.added + x.updated + x.removed, 0);
      if (n) st.data = await GF.API._req('GET', `/registers/${st.dept}/${period}?mode=${st.mode}`);
    }
  } catch (e) {
    st.err = e.message;
  } finally {
    st.busy = false;
    if (GF.state.view === 'registers') GF.render.all();
  }
};

GF.WWF.regPickDept = (id) => { st.dept = id; st.data = null; st.calc = null; GF.WWF.regLoad(); };

/* calculated sections (the workbook's `auto`), from GET …/calculated */
const tbl = (heads, rows) => `<div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%;font-size:12.5px">
  <tr>${heads.map(h => `<th style="text-align:left;padding:4px 6px;color:var(--ink-2);font-weight:600;border-bottom:1px solid var(--line)">${h}</th>`).join('')}</tr>
  ${rows.map(r => `<tr>${r.map(c => `<td style="padding:4px 6px;border-bottom:1px solid var(--line)">${c}</td>`).join('')}</tr>`).join('')}</table></div>`;
function autoHtml(sec) {
  const c = st.calc, key = (sec.definition || {}).auto;
  const plan = GF.WWF.planAutoHtml ? GF.WWF.planAutoHtml(key, c, st.planWeek) : null;   // Cultivation / Production plans
  if (plan != null) return plan;
  if (!c) return `<div style="font-size:12px;color:var(--ink-3)">—</div>`;
  const e = (v) => GF.esc(String(v == null ? '—' : v));
  if (key === 'method') {
    const m = c.method;
    return `<ul style="margin:4px 0 0 18px;font-size:12.5px">
      <li>${AL('Task entries', 'Внесени задачи')}: <b>${m.entries}</b> · ${AL('completed', 'завршени')}: <b>${m.completed}</b></li>
      <li>${AL('Weeks with entries', 'Недели со внесови')}: <b>${m.weeks_with_entries}</b>${m.first_week ? ` (${e(m.first_week)} → ${e(m.last_week)})` : ''}</li>
      <li>${AL('Weeks without entries', 'Недели без внесови')}: ${m.weeks_without_entries.length ? e(m.weeks_without_entries.join(', ')) : '—'}</li>
      <li style="color:var(--ink-3)">${AL('Calculated by WWF from the department\'s tasks and weekly registers; not edited by hand.', 'Пресметано од WWF од задачите и неделните регистри на секторот; не се уредува рачно.')}</li></ul>`;
  }
  if (key === 'bytype') return tbl([AL('Type', 'Вид'), AL('Entries', 'Внесови'), AL('Completed', 'Завршени'), AL('Share', 'Удел')],
    c.bytype.map(t => [e(t.type), t.entries, t.completed, `${String(t.share_pct).replace('.', ',')} %`]));
  if (key === 'bymonth') return tbl([AL('Month', 'Месец'), AL('Entries', 'Внесови'), AL('Completed', 'Завршени'), AL('Ongoing / planned', 'Во тек / планирани'), AL('Blocked', 'Блокирани')],
    c.bymonth.filter(m => m.entries).map(m => [AL(m.en, m.mk), m.entries, m.completed, m.ongoing_or_planned, m.blocked]));
  if (key === 'devsum') return tbl([AL('Register', 'Регистар'), AL('Items', 'Ставки'), AL('Closed', 'Затворени'), AL('Open', 'Отворени')],
    c.devsum.map(d => [e(AL(d.title, d.title_mk || d.title)), d.items, e(d.closed), e(d.open)]));
  if (key === 'gantt') {
    const mon = GF.state.lang === 'mk' ? ['Ј','Ф','М','А','М','Ј','Ј','А','С','О','Н','Д'] : ['J','F','M','A','M','J','J','A','S','O','N','D'];
    return tbl([AL('Milestone', 'Чекор')].concat(mon), c.gantt.map(g => [e(g.milestone)].concat(g.months.map(x => x || ''))));
  }
  return `<div style="font-size:12px;color:var(--ink-3)">${AL('Calculated in the department workbook; WWF does not calculate this one yet.', 'Се пресметува во работната книга; WWF сè уште не го пресметува.')}</div>`;
}
function sumLine(sec) {
  const key = `${st.mode}.${sec.key}`, sm = st.calc && st.calc.sums && st.calc.sums[key];
  if (!sm) return '';
  const n = (v) => Number(v).toLocaleString('mk-MK', { maximumFractionDigits: 2 });
  return `<div style="font-size:12.5px;margin-top:6px"><b>${n(sm.total_mkd)} MKD</b> · ≈ ${n(sm.total_eur)} EUR · ${AL('incl. VAT', 'со ДДВ')} ${sm.vat_pct}%: ${n(sm.total_mkd_incl_vat)} MKD${sm.open_lines ? ` · ${sm.open_lines} ${AL('open lines', 'отворени ставки')}` : ''}</div>`;
}
GF.WWF.regFill = async (kind) => {
  try {
    const r = await GF.API._req('POST', `/registers/${st.dept}/${st.year}/fill/${kind}`);
    GF.toast(kind === 'workload' ? AL(`${r.rows} rows filled`, `${r.rows} редови пополнети`)
                                 : AL(`${r.added} rows added`, `${r.added} редови додадени`), 'success');
    GF.WWF.regLoad();
  } catch (e) { GF.toast(e.message, 'error'); }
};
GF.WWF.regLoadDirections = async () => {
  try {
    const r = await GF.API._req('POST', `/registers/${st.dept}/${st.year}/load-directions`);
    GF.toast(AL(`${r.rows} directions and decisions up to date`, `${r.rows} насоки и одлуки ажурирани`), 'success');
    GF.WWF.regLoad();
  } catch (e) { GF.toast(e.message, 'error'); }
};
GF.WWF.regAcceptPlan = async () => {
  if (!confirm(AL(`Accept the plan for ${st.year + 1}? Each roadmap milestone becomes a planned task in the week it starts, with a reminder in the week it is due. Accepting again updates them.`,
                  `Да се прифати планот за ${st.year + 1}? Секој чекор од патоказот станува планирана задача во неделата кога почнува, со потсетник во неделата кога е рокот. Повторно прифаќање ги ажурира.`))) return;
  try {
    const r = await GF.API._req('POST', `/registers/${st.dept}/${st.year}/accept-plan`);
    GF.toast(AL(`Plan ${r.plan_year}: ${r.created} tasks created, ${r.updated} updated${r.skipped.length ? `, ${r.skipped.length} rows skipped (no start date)` : ''}`,
                `План ${r.plan_year}: ${r.created} нови задачи, ${r.updated} ажурирани${r.skipped.length ? `, ${r.skipped.length} редови прескокнати (без почеток)` : ''}`), 'success');
    if (GF.WWF.loadAndRender) GF.WWF.loadAndRender();
  } catch (e) { GF.toast(e.message, 'error'); }
};

const inSt = 'font:inherit;font-size:12.5px;padding:4px 6px;border:1px solid var(--field-line, var(--line));border-radius:6px;background:var(--field-bg, var(--surface-2));color:var(--ink);width:100%;box-sizing:border-box;min-width:90px';

function cell(sec, row, f, ro) {
  const v = (row && row.data && row.data[f.k] != null) ? String(row.data[f.k]) : '';
  if (f.k === 'no' && (sec.definition || {}).num) ro = true;     // the number is given by the system
  if (f.k === 'level' && !v && row && st.calc && st.calc.risks && st.calc.risks[row.id]) {
    const auto = bi(st.calc.risks[row.id]);
    if (ro) return `<td style="padding:4px 6px;font-size:12.5px;color:var(--ink-3)">${GF.esc(auto)} (${AL('auto', 'авто')})</td>`;
    f = Object.assign({}, f, { _auto: auto });
  }
  if (ro) return `<td style="padding:4px 6px;font-size:12.5px;white-space:pre-wrap;vertical-align:top">${GF.esc(bi(v) || v || '')}</td>`;
  const id = `data-reg-row="${row ? row.id : ''}" data-reg-sec="${sec.id}" data-reg-k="${GF.esc(f.k)}"`;
  const on = `onchange="GF.WWF.regSaveCell(this)"`;
  let input;
  if (f.type === 'select') {
    const opts = (f.opts || []).map(o => `<option value="${GF.esc(o)}"${o === v ? ' selected' : ''}>${GF.esc(bi(o))}</option>`).join('');
    const extra = v && !(f.opts || []).includes(v) ? `<option value="${GF.esc(v)}" selected>${GF.esc(v)}</option>` : '';
    input = `<select ${id} ${on} style="${inSt}"><option value="">${f._auto ? GF.esc(f._auto) + ' (' + AL('auto', 'авто') + ')' : ''}</option>${opts}${extra}</select>`;
  } else if (f.type === 'textarea' || f.type === 'log') {      // log: dated progress notes
    input = `<textarea ${id} ${on} rows="2" style="${inSt};resize:vertical">${GF.esc(v)}</textarea>`;
  } else {
    const type = f.type === 'date' ? 'date' : 'text';
    const num = f.type === 'number' ? ` inputmode="decimal" placeholder="${f.min != null ? f.min : ''}${f.max != null ? '–' + f.max : ''}"`
      : f.type === 'amount' ? ` inputmode="decimal" placeholder="MKD"`
      : f.type === 'days' ? ` placeholder="${AL('e.g. Mon,Wed,Fri', 'пр. Пон,Сре,Пет')}"` : '';
    const list = f.list && f.list.length ? ` list="reg-list-${sec.id}-${GF.esc(f.k)}"` : '';
    input = `<input type="${type}" ${id} ${on} value="${GF.esc(v)}"${num}${list} style="${inSt}">`;
  }
  return `<td style="padding:3px 4px;vertical-align:top">${input}</td>`;
}

function sectionHtml(sec, ro) {
  const def = sec.definition || {};
  const help = def.h ? `<div style="font-size:11.5px;color:var(--ink-3);margin:2px 0 6px">${GF.esc(bi(def.h))}</div>` : '';
  const title = `<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">
      <b style="font-size:13.5px">${GF.esc(AL(sec.title, sec.title_mk || sec.title))}</b>
      <span style="font-size:11px;color:var(--ink-3)">${sec.rows.length} ${AL('rows', 'редови')}</span>
      <div style="flex:1"></div>
      ${ro ? '' : `<button class="btn btn-sm" onclick="GF.WWF.regAddRow('${sec.id}')">+ ${AL('Add row', 'Додај ред')}</button>`}
    </div>`;
  const anchor = ` id="reg-sec-${GF.esc(sec.key)}"`;
  if (sec.kind === 'text') {
    const items = sec.rows.map(r => `<div style="display:flex;gap:6px;margin:3px 0">
        ${ro ? `<div style="font-size:12.5px;white-space:pre-wrap">• ${GF.esc(r.data.text || '')}</div>`
             : `<textarea data-reg-row="${r.id}" data-reg-sec="${sec.id}" data-reg-k="text" onchange="GF.WWF.regSaveCell(this)" rows="1" style="${inSt}">${GF.esc(r.data.text || '')}</textarea>
                <button type="button" class="btn btn-sm reg-edit reg-edit-inline" onclick="GF.WWF.regSheet('${sec.id}','${r.id}')">${AL('Edit', 'Уреди')}</button>
                <button class="btn btn-sm" title="${AL('Delete', 'Избриши')}" onclick="GF.WWF.regDelete('${r.id}')">✕</button>`}
      </div>`).join('');
    return `<div class="reg-sec"${anchor} style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--surface)">${title}${help}${items || `<div style="font-size:12px;color:var(--ink-3)">—</div>`}</div>`;
  }
  let fields = (def.fields || []).filter(f => f && f.k);
  if (def.num && !fields.some(f => f.k === 'no')) fields = [{ k: 'no', t: 'Бр. | No.', type: 'text' }].concat(fields);
  const lists = fields.filter(f => f.list && f.list.length).map(f =>
    `<datalist id="reg-list-${sec.id}-${GF.esc(f.k)}">${f.list.map(o => `<option value="${GF.esc(o)}">`).join('')}</datalist>`).join('');
  const ths = fields.map(f => `<th style="text-align:left;font-size:11px;font-weight:600;color:var(--ink-2);padding:4px 6px;vertical-align:bottom">
      ${GF.esc(bi(f.t))}${f.decision ? ` <span title="${AL('A person decides this; the assistant never fills it', 'Ова го одлучува човек; асистентот никогаш не го пополнува')}">⚖</span>` : ''}</th>`).join('');
  // On a row that mirrors a system record (source 'system') the record's fields are read here and
  // corrected where the record lives; the fields the module does not hold stay the department's.
  const own = ((((st.data || {}).links || {})[sec.key]) || {}).fields || [];
  // touch (floor layout): an Edit button opens the row in a bottom sheet with full-size fields (regSheet)
  const editTd = (r) => ro ? '' : `<td class="reg-edit-td"><button type="button" class="btn btn-sm reg-edit" onclick="GF.WWF.regSheet('${sec.id}','${r.id}')">${AL('Edit', 'Уреди')}</button></td>`;
  const trs = sec.rows.map(r => `<tr${r.source === 'system' ? ' data-reg-system="1"' : ''}>${fields.map(f => cell(sec, r, f, ro || (r.source === 'system' && own.includes(f.k)))).join('')}${editTd(r)}
      ${ro ? '' : r.source === 'system' ? `<td style="vertical-align:top;font-size:11px;color:var(--ink-3);white-space:nowrap" title="${AL('From the system record — correct it there', 'Од записот во системот — исправете го таму')}">⛓</td>` : `<td style="vertical-align:top"><button class="btn btn-sm" title="${AL('Delete row', 'Избриши ред')}" onclick="GF.WWF.regDelete('${r.id}')">✕</button></td>`}</tr>`).join('');
  return `<div class="reg-sec"${anchor} style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--surface)">
    ${title}${help}${lists}
    <div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%"><thead><tr>${ths}${ro ? '' : '<th class="reg-edit-td"></th><th></th>'}</tr></thead>
    <tbody>${trs || `<tr><td colspan="${fields.length + 2}" style="font-size:12px;color:var(--ink-3);padding:6px">${st.mode === 'weekly' ? AL('No entries this week', 'Нема внесови оваа недела') : AL('No entries yet', 'Сè уште нема внесови')}</td></tr>`}</tbody></table></div>
  </div>`;
}

// One bar of the week's sections, each with its state (design: docs/DESIGN-SYSTEMS-2026-12.md):
// a filled dot when it has rows, an empty one when not, red when an issue or deviation is still open.
// A click scrolls to the section; every section stays on the page.
function secBar(sections) {
  if (st.mode !== 'weekly') return '';
  const list = sections.filter(s => s.kind !== 'auto');
  if (list.length < 3) return '';
  const openRow = (r) => { const v = String((r.data || {}).status || ''); return v && !/затвор|closed/i.test(v); };
  return `<nav class="gf-secbar" aria-label="${AL('Sections', 'Делови')}">${list.map(s => {
    const n = (s.rows || []).length;
    const open = (s.rows || []).filter(openRow).length;
    const state = open ? 'open' : n ? 'ok' : '';
    return `<button type="button" data-sec="${GF.esc(s.key)}" onclick="GF.WWF.regJump('${GF.esc(s.key)}')"><i class="${state}" aria-hidden="true"></i>${GF.esc(AL(s.title, s.title_mk || s.title))}${open
      ? ` <b style="color:var(--red)">${open} ${AL('open', 'отворени')}</b>` : n ? ` <span style="color:var(--ink-3)">${n}</span>` : ''}</button>`;
  }).join('')}<button type="button" class="gf-one" data-one-toggle aria-pressed="${oneAtATime() ? 'true' : 'false'}" onclick="GF.WWF.regOneToggle()">${AL('One section at a time', 'Еден дел наеднаш')}</button></nav>`;
}
// "One section at a time" (2026-12-19): the section bar shows a single section
// instead of the whole week, so a long register is a short form. The choice is
// remembered per browser; the bar's buttons then switch sections.
const oneAtATime = () => { try { return localStorage.getItem('gf_reg_one') === '1'; } catch (e) { return false; } };
function applyOne(key) {
  const view = document.getElementById('registers-view'); if (!view) return;
  const secs = [...view.querySelectorAll('.reg-sec[id^="reg-sec-"]')];
  const on = oneAtATime() && secs.length > 2;
  if (!on) { view.removeAttribute('data-one'); secs.forEach(x => x.classList.remove('gf-focus')); view.querySelectorAll('.gf-secbar [data-sec]').forEach(b => b.removeAttribute('aria-current')); return; }
  const want = key || st.focus || (secs[0] && secs[0].id.slice(8));
  st.focus = want;
  view.setAttribute('data-one', want);
  secs.forEach(x => x.classList.toggle('gf-focus', x.id === 'reg-sec-' + want));
  view.querySelectorAll('.gf-secbar [data-sec]').forEach(b => b.toggleAttribute('aria-current', b.dataset.sec === want));
}
GF.WWF.regOneToggle = () => {
  try { localStorage.setItem('gf_reg_one', oneAtATime() ? '0' : '1'); } catch (e) {}
  const b = document.querySelector('[data-one-toggle]'); if (b) b.setAttribute('aria-pressed', oneAtATime() ? 'true' : 'false');
  applyOne();
};
GF.WWF.regJump = (key) => {
  if (oneAtATime()) { applyOne(key); return; }
  const el = document.getElementById('reg-sec-' + key); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

GF.views.registers = function () {
  setTimeout(() => applyOne(), 0);   // keep the chosen section after every redraw
  if (!st.data && !st.busy && !st.err) setTimeout(GF.WWF.regLoad, 0);
  const d = st.data;
  const deptOpts = (st.depts || []).map(x =>
    `<option value="${x.department_id}"${x.department_id === st.dept ? ' selected' : ''}>${GF.esc(AL(x.org_name || x.name, x.name_mk))}</option>`).join('');
  const head = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 4px 10px">
      <h2 style="margin:0;font-size:19px;font-weight:800;color:var(--ink)">${AL('Department registers', 'Регистри на секторот')}</h2>
      <div style="flex:1"></div>
      <select onchange="GF.WWF.regPickDept(this.value)" style="${inSt};width:auto">${deptOpts}</select>
      ${st.mode === 'weekly' ? `
      <button class="btn btn-sm" onclick="GF.WWF.regShiftWeek(-1)">‹</button>
      <b style="font-size:13px;min-width:78px;text-align:center">${GF.esc(st.week || '')}</b>
      <button class="btn btn-sm" onclick="GF.WWF.regShiftWeek(1)">›</button>
      <button class="btn btn-sm" onclick="GF.WWF._reg.week=null;GF.WWF.regLoad()">${AL('This week', 'Оваа недела')}</button>` : `
      <button class="btn btn-sm" onclick="GF.WWF.regShiftYear(-1)">‹</button>
      <b style="font-size:13px;min-width:48px;text-align:center">${GF.esc(String(st.year || ''))}</b>
      <button class="btn btn-sm" onclick="GF.WWF.regShiftYear(1)">›</button>`}
      ${d && !d.locked && GF.WWF.raToggle ? `<button class="btn btn-sm${(GF.WWF._ra || {}).open ? ' btn-primary' : ''}" title="${AL('Ask the assistant to propose changes to these registers; you tick what is applied', 'Побарајте од асистентот да предложи промени во регистрите; вие означувате што се применува')}" onclick="GF.WWF.raToggle()">✨ ${AL('Propose changes', 'Предложи промени')}</button>` : ''}
      ${st.mode === 'weekly' && d && !d.locked ? `<button class="btn btn-sm" title="${AL('The open issues, deviations and other open rows of last week come into this week, with their numbers', 'Отворените проблеми, отстапувања и другите отворени редови од минатата недела доаѓаат во оваа недела, со своите броеви')}" onclick="GF.WWF.regCarry()">↪ ${AL('Bring open rows from last week', 'Пренеси ги отворените редови од минатата недела')}</button>` : ''}
    </div>
    <div class="reg-modes" style="display:flex;gap:6px;flex-wrap:wrap;margin:0 4px 10px">
      ${MODES.filter(x => !x.only || x.only === deptCode()).map(x => `<button class="btn btn-sm${st.mode === x.m ? ' btn-primary' : ''}" onclick="GF.WWF.regPickMode('${x.m}')">${AL(x.en, x.mk)}${x.m === 'weekly' ? '' : ' ' + ((st.year || 0) + (x.next ? 1 : 0))}</button>`).join('')}
    </div>`;
  if (st.err) return `<div style="padding:4px 2px 40px">${head}<div style="color:#E5484D;font-size:13px">${GF.esc(st.err)}</div></div>`;
  if (!d) return `<div style="padding:4px 2px 40px">${head}<div style="color:var(--ink-3);font-size:13px">${st.busy ? AL('Loading…', 'Се вчитува…') : (st.depts && !st.depts.length ? AL('No department of this organisation has its workbook registers yet — an administrator syncs them.', 'Ниту еден сектор сè уште нема регистри — администраторот ги синхронизира.') : '')}</div></div>`;
  const ro = !!d.locked;
  const note = st.mode !== 'weekly'
    ? `<div style="font-size:12px;color:var(--ink-3);margin:0 4px 8px">${AL('The year documents of the department workbook. Calculated sections come from WWF\'s own data; the annual workbook file fills the rest, and rows entered here stay.', 'Годишните документи од работната книга. Пресметаните делови доаѓаат од податоците во WWF; годишната датотека го пополнува останатото, а редовите внесени тука остануваат.')}</div>`
    : ro
    ? `<div style="font-size:12.5px;color:var(--ink-2);margin:0 4px 8px">🔒 ${AL('This week\'s report is locked — the registers are the submitted record.', 'Извештајот за оваа недела е заклучен — регистрите се поднесениот запис.')}</div>`
    : `<div style="font-size:12px;color:var(--ink-3);margin:0 4px 8px">${AL('Each change saves on its own. Rows imported from the department workbook are replaced when a newer workbook file for this week is imported; rows entered here stay.', 'Секоја промена се зачувува сама. Редовите од работната книга се заменуваат при увоз на понова датотека за неделата; редовите внесени тука остануваат.')}</div>`;
  const yearMode = st.mode !== 'weekly';
  const sections = d.sections.filter(s => yearMode || s.kind !== 'auto' || ['cp_week', 'dp_week'].includes((s.definition || {}).auto));
  const extras = (sec) => {
    const def = sec.definition || {};
    let x = sumLine(sec);
    if (def.fill === 'unfinished') x += `<button class="btn btn-sm" style="margin-top:6px" onclick="GF.WWF.regFill('unfinished')">⤓ ${AL(`Add the unfinished tasks and open issues of ${st.year}`, `Додај ги незавршените задачи и отворените проблеми од ${st.year}`)}</button>`;
    const owner = st.mode === 'weekly' && (d.links || {})[sec.key];
    if (owner) x += `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">
        ${ro ? '' : `<button class="btn btn-sm" data-reg-link="${GF.esc(sec.key)}" onclick="GF.WWF.regFillSystem('${GF.esc(sec.key)}')">⟳ ${AL('Refresh from the system', 'Освежи од системот')}</button>`}
        <span style="font-size:11.5px;color:var(--ink-3)">${AL('Recorded in', 'Се евидентира во')} ${GF.esc(bi(owner.owner))}. ${AL('Rows marked ⛓ come from there; only the fields it does not record are filled here.', 'Редовите означени со ⛓ доаѓаат од таму; тука се пополнуваат само полињата што таму не се евидентираат.')}</span></div>`;
    if (GF.WWF.planFillButton) x += GF.WWF.planFillButton(def.fill);   // the plan's rooms, build and harvests
    if (def.fill === 'workload') x += `<button class="btn btn-sm" style="margin-top:6px" onclick="GF.WWF.regFill('workload')">⤓ ${AL(`Fill ${st.year} from the year's data`, `Пополни ${st.year} од податоците за годината`)}</button>`;
    if (st.mode === 'plan' && sec.key === 'directions') x += `<button class="btn btn-sm" style="margin-top:6px" onclick="GF.WWF.regLoadDirections()">⬇ ${AL('Load the directions and decisions from management', 'Вчитај ги насоките и одлуките од управата')}</button>`;
    if (st.mode === 'plan' && sec.key === 'roadmap') x += ` <button class="btn btn-sm btn-primary" style="margin-top:6px" onclick="GF.WWF.regAcceptPlan()">✔ ${AL(`Accept the plan for ${st.year + 1}`, `Прифати го планот за ${st.year + 1}`)}</button>`;
    return x;
  };
  const render1 = (sec) => sec.kind === 'auto'
    ? `<div class="reg-sec" style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--surface)">
         <b style="font-size:13.5px">${GF.esc(AL(sec.title, sec.title_mk || sec.title))}</b> <span style="font-size:11px;color:var(--ink-3)">${AL('calculated', 'пресметано')}</span>${autoHtml(sec)}${!ro && GF.WWF.planFillButton ? GF.WWF.planFillButton((sec.definition || {}).fill) : ''}</div>`
    : sectionHtml(sec, ro).replace(/<\/div>\s*$/, extras(sec) + '</div>');
  return `<div id="registers-view" style="padding:4px 2px 40px">${head}${note}${secBar(sections)}${!ro && GF.WWF.raHtml ? GF.WWF.raHtml() : ''}
    ${sections.length ? sections.map(render1).join('') : `<div style="color:var(--ink-3);font-size:13px">${AL('This department has no registers yet.', 'Овој сектор сè уште нема регистри.')}</div>`}
  </div>`;
};

// The row editor for touch screens (review 2026-12-20): a table of small inputs is hard to fill with a
// glove, so on the floor layout each row opens in a bottom sheet — one field per line, full width,
// labels above. It renders the same cells (same rules for system rows and the auto risk level) and
// saves through the same regSaveCell, so nothing about what is stored changes.
GF.WWF.regSheet = (secId, rowId) => {
  const sec = ((st.data || {}).sections || []).find(x => x.id === secId);
  const row = sec && sec.rows.find(r => r.id === rowId); if (!row) return;
  const def = sec.definition || {};
  let fields = (def.fields || []).filter(f => f && f.k);
  if (def.num && !fields.some(f => f.k === 'no')) fields = [{ k: 'no', t: 'Бр. | No.', type: 'text' }].concat(fields);
  if (sec.kind === 'text') fields = [{ k: 'text', t: 'Текст | Text', type: 'textarea' }];   // a free-text section: one note per row
  const own = ((((st.data || {}).links || {})[sec.key]) || {}).fields || [];
  const body = fields.map(f => {
    const td = cell(sec, row, f, row.source === 'system' && own.includes(f.k));
    const inner = td.replace(/^<td[^>]*>/, '').replace(/<\/td>$/, '');
    return `<label class="reg-sheet__f"><span>${GF.esc(bi(f.t))}</span>${inner}</label>`;
  }).join('');
  let el = document.getElementById('reg-sheet');
  if (!el) { el = document.createElement('div'); el.id = 'reg-sheet'; el.className = 'reg-sheet'; document.body.appendChild(el); }
  el.innerHTML = `<div class="reg-sheet__back" onclick="GF.WWF.regSheetClose()"></div>
    <div class="reg-sheet__panel" role="dialog" aria-modal="true" aria-label="${GF.esc(AL(sec.title, sec.title_mk || sec.title))}">
      <div class="reg-sheet__head"><b>${GF.esc(AL(sec.title, sec.title_mk || sec.title))}</b>
        <button type="button" class="btn btn-primary" onclick="GF.WWF.regSheetClose()">${AL('Done', 'Готово')}</button></div>
      <div class="reg-sheet__body">${body}</div>
      <div class="reg-sheet__note">${AL('Each field saves when you leave it.', 'Секое поле се зачувува кога ќе го напуштите.')}</div>
    </div>`;
  el.hidden = false;
  const first = el.querySelector('.reg-sheet__body :is(input,select,textarea):not([disabled])'); if (first) first.focus();
};
GF.WWF.regSheetClose = () => {
  const el = document.getElementById('reg-sheet'); if (!el || el.hidden) return;
  const a = document.activeElement; if (a && el.contains(a) && a.blur) a.blur();   // a pending change saves first
  el.hidden = true; GF.render.all();
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') GF.WWF.regSheetClose(); });

GF.WWF.regSaveCell = async (el) => {
  const rowId = el.getAttribute('data-reg-row'), secId = el.getAttribute('data-reg-sec'), k = el.getAttribute('data-reg-k');
  const sec = st.data.sections.find(s => s.id === secId);
  const row = sec && sec.rows.find(r => r.id === rowId);
  if (!row) return;
  const data = Object.assign({}, row.data, { [k]: el.value });
  try {
    const saved = await GF.API._req('PATCH', `/registers/rows/${rowId}`, { data });
    row.data = saved.data; row.source = saved.source;
    el.style.borderColor = 'var(--primary)';
    setTimeout(() => { el.style.borderColor = ''; }, 900);
  } catch (e) {
    el.style.borderColor = '#E5484D';
    GF.toast(e.message, 'error');
  }
};

GF.WWF.regFillSystem = async (key) => {
  try {
    const r = await GF.API._req('POST', `/registers/${st.dept}/${st.week}/fill/system/${encodeURIComponent(key)}`);
    const x = (r.sections || {})[key] || {};
    const n = (x.added || 0) + (x.updated || 0) + (x.removed || 0);
    GF.toast(n ? AL(`${x.added || 0} added, ${x.updated || 0} updated, ${x.removed || 0} removed`, `${x.added || 0} додадени, ${x.updated || 0} ажурирани, ${x.removed || 0} отстранети`)
               : AL('Already up to date', 'Веќе е ажурно'), n ? 'success' : 'info');
    GF.WWF.regLoad();
  } catch (e) { GF.toast(e.message, 'error'); }
};

GF.WWF.regCarry = async () => {
  try {
    const r = await GF.API._req('POST', `/registers/${st.dept}/${st.week}/carry`);
    const n = Object.values(r.carried || {}).reduce((a, b) => a + b, 0);
    GF.toast(n ? AL(`${n} rows brought from last week`, `${n} редови пренесени од минатата недела`)
               : AL('Nothing open last week to bring', 'Нема отворени редови од минатата недела'), n ? 'success' : 'info');
    GF.WWF.regLoad();
  } catch (e) { GF.toast(e.message, 'error'); }
};

GF.WWF.regAddRow = async (secId) => {
  try {
    const made = await GF.API._req('POST', '/registers/rows', { section_id: secId, period: GF.WWF._regPeriod(), data: {} });
    await GF.WWF.regLoad();
    if (GF.state.layout === 'floor' && made && made.id && innerWidth <= 1100) GF.WWF.regSheet(secId, made.id);
  } catch (e) { GF.toast(e.message, 'error'); }
};

GF.WWF.regDelete = async (rowId) => {
  if (!confirm(AL('Delete this row?', 'Да се избрише овој ред?'))) return;
  try {
    await GF.API._req('DELETE', `/registers/rows/${rowId}`);
    GF.WWF.regLoad();
  } catch (e) { GF.toast(e.message, 'error'); }
};

GF.WWF._registerFullPageView({
  key: 'registers', icon: 'layers', label: () => AL('Registers', 'Регистри'),
  guard: () => ELEVATED.includes((GF.API.user || {}).role),
  insertBefore: 'report',
});
})();
