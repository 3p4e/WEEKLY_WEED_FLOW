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
                  'CU_MGR', 'IR_MGR', 'MU_MGR', 'QP'];
const st = GF.WWF._reg = GF.WWF._reg || { dept: null, week: null, data: null, depts: null, err: null, busy: false };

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
    st.data = st.dept ? await GF.API._req('GET', `/registers/${st.dept}/${st.week}`) : null;
  } catch (e) {
    st.err = e.message;
  } finally {
    st.busy = false;
    if (GF.state.view === 'registers') GF.render.all();
  }
};

GF.WWF.regPickDept = (id) => { st.dept = id; st.data = null; GF.WWF.regLoad(); };

const inSt = 'font:inherit;font-size:12.5px;padding:4px 6px;border:1px solid var(--line);border-radius:6px;background:var(--surface-2);color:var(--ink);width:100%;box-sizing:border-box;min-width:90px';

function cell(sec, row, f, ro) {
  const v = (row && row.data && row.data[f.k] != null) ? String(row.data[f.k]) : '';
  if (f.k === 'no' && (sec.definition || {}).num) ro = true;     // the number is given by the system
  if (ro) return `<td style="padding:4px 6px;font-size:12.5px;white-space:pre-wrap;vertical-align:top">${GF.esc(bi(v) || v || '')}</td>`;
  const id = `data-reg-row="${row ? row.id : ''}" data-reg-sec="${sec.id}" data-reg-k="${GF.esc(f.k)}"`;
  const on = `onchange="GF.WWF.regSaveCell(this)"`;
  let input;
  if (f.type === 'select') {
    const opts = (f.opts || []).map(o => `<option value="${GF.esc(o)}"${o === v ? ' selected' : ''}>${GF.esc(bi(o))}</option>`).join('');
    const extra = v && !(f.opts || []).includes(v) ? `<option value="${GF.esc(v)}" selected>${GF.esc(v)}</option>` : '';
    input = `<select ${id} ${on} style="${inSt}"><option value=""></option>${opts}${extra}</select>`;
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
  if (sec.kind === 'text') {
    const items = sec.rows.map(r => `<div style="display:flex;gap:6px;margin:3px 0">
        ${ro ? `<div style="font-size:12.5px;white-space:pre-wrap">• ${GF.esc(r.data.text || '')}</div>`
             : `<textarea data-reg-row="${r.id}" data-reg-sec="${sec.id}" data-reg-k="text" onchange="GF.WWF.regSaveCell(this)" rows="1" style="${inSt}">${GF.esc(r.data.text || '')}</textarea>
                <button class="btn btn-sm" title="${AL('Delete', 'Избриши')}" onclick="GF.WWF.regDelete('${r.id}')">✕</button>`}
      </div>`).join('');
    return `<div class="reg-sec" style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--surface)">${title}${help}${items || `<div style="font-size:12px;color:var(--ink-3)">—</div>`}</div>`;
  }
  let fields = (def.fields || []).filter(f => f && f.k);
  if (def.num && !fields.some(f => f.k === 'no')) fields = [{ k: 'no', t: 'Бр. | No.', type: 'text' }].concat(fields);
  const lists = fields.filter(f => f.list && f.list.length).map(f =>
    `<datalist id="reg-list-${sec.id}-${GF.esc(f.k)}">${f.list.map(o => `<option value="${GF.esc(o)}">`).join('')}</datalist>`).join('');
  const ths = fields.map(f => `<th style="text-align:left;font-size:11px;font-weight:600;color:var(--ink-2);padding:4px 6px;vertical-align:bottom">
      ${GF.esc(bi(f.t))}${f.decision ? ` <span title="${AL('A person decides this; the assistant never fills it', 'Ова го одлучува човек; асистентот никогаш не го пополнува')}">⚖</span>` : ''}</th>`).join('');
  const trs = sec.rows.map(r => `<tr>${fields.map(f => cell(sec, r, f, ro)).join('')}
      ${ro ? '' : `<td style="vertical-align:top"><button class="btn btn-sm" title="${AL('Delete row', 'Избриши ред')}" onclick="GF.WWF.regDelete('${r.id}')">✕</button></td>`}</tr>`).join('');
  return `<div class="reg-sec" style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--surface)">
    ${title}${help}${lists}
    <div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%"><thead><tr>${ths}${ro ? '' : '<th></th>'}</tr></thead>
    <tbody>${trs || `<tr><td colspan="${fields.length + 1}" style="font-size:12px;color:var(--ink-3);padding:6px">${AL('No entries this week', 'Нема внесови оваа недела')}</td></tr>`}</tbody></table></div>
  </div>`;
}

GF.views.registers = function () {
  if (!st.data && !st.busy && !st.err) setTimeout(GF.WWF.regLoad, 0);
  const d = st.data;
  const deptOpts = (st.depts || []).map(x =>
    `<option value="${x.department_id}"${x.department_id === st.dept ? ' selected' : ''}>${GF.esc(AL(x.org_name || x.name, x.name_mk))}</option>`).join('');
  const head = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 4px 10px">
      <h2 style="margin:0;font-size:19px;font-weight:800;color:var(--ink)">${AL('Department registers', 'Регистри на секторот')}</h2>
      <div style="flex:1"></div>
      <select onchange="GF.WWF.regPickDept(this.value)" style="${inSt};width:auto">${deptOpts}</select>
      <button class="btn btn-sm" onclick="GF.WWF.regShiftWeek(-1)">‹</button>
      <b style="font-size:13px;min-width:78px;text-align:center">${GF.esc(st.week || '')}</b>
      <button class="btn btn-sm" onclick="GF.WWF.regShiftWeek(1)">›</button>
      <button class="btn btn-sm" onclick="GF.WWF._reg.week=null;GF.WWF.regLoad()">${AL('This week', 'Оваа недела')}</button>
      ${d && !d.locked ? `<button class="btn btn-sm" title="${AL('The open issues, deviations and other open rows of last week come into this week, with their numbers', 'Отворените проблеми, отстапувања и другите отворени редови од минатата недела доаѓаат во оваа недела, со своите броеви')}" onclick="GF.WWF.regCarry()">↪ ${AL('Bring open rows from last week', 'Пренеси ги отворените редови од минатата недела')}</button>` : ''}
    </div>`;
  if (st.err) return `<div style="padding:4px 2px 40px">${head}<div style="color:#E5484D;font-size:13px">${GF.esc(st.err)}</div></div>`;
  if (!d) return `<div style="padding:4px 2px 40px">${head}<div style="color:var(--ink-3);font-size:13px">${st.busy ? AL('Loading…', 'Се вчитува…') : (st.depts && !st.depts.length ? AL('No department of this organisation has its workbook registers yet — an administrator syncs them.', 'Ниту еден сектор сè уште нема регистри — администраторот ги синхронизира.') : '')}</div></div>`;
  const ro = !!d.locked;
  const note = ro
    ? `<div style="font-size:12.5px;color:var(--ink-2);margin:0 4px 8px">🔒 ${AL('This week\'s report is locked — the registers are the submitted record.', 'Извештајот за оваа недела е заклучен — регистрите се поднесениот запис.')}</div>`
    : `<div style="font-size:12px;color:var(--ink-3);margin:0 4px 8px">${AL('Each change saves on its own. Rows imported from the department workbook are replaced when a newer workbook file for this week is imported; rows entered here stay.', 'Секоја промена се зачувува сама. Редовите од работната книга се заменуваат при увоз на понова датотека за неделата; редовите внесени тука остануваат.')}</div>`;
  const sections = d.sections.filter(s => s.kind !== 'auto');
  return `<div id="registers-view" style="padding:4px 2px 40px">${head}${note}
    ${sections.length ? sections.map(s => sectionHtml(s, ro)).join('') : `<div style="color:var(--ink-3);font-size:13px">${AL('This department has no registers yet.', 'Овој сектор сè уште нема регистри.')}</div>`}
  </div>`;
};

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
    await GF.API._req('POST', '/registers/rows', { section_id: secId, period: st.week, data: {} });
    GF.WWF.regLoad();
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
