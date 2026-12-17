/* ══════════════════════════════════════════════════════════════════════
   Decisions and directives — Phase 6 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md
   (the workbook executive page's "Decisions" tab, on the shared database).

   • Decision register: every request the departments make to management —
     their weekly issues and the lines of the year documents' "Decisions
     needed from management" / "Recommendations" — undecided first. An
     executive (Owner, CEO, COO) decides each: Approved · Deferred · Rejected ·
     More information needed, with a note.
   • Tasks and directives to one department or to all.
   • Both land at once in the department's plan, "Management directions",
     where the department answers; the answers are listed here.
   Department managers see what concerns their own department, read-only.
   Backend: app/api/execloop.py.
   ════════════════════════════════════════════════════════════════════ */
(function () {
const ELEVATED = ['ADMIN', 'OWNER', 'CEO', 'COO', 'QA_MGR', 'QC_MGR', 'PR_MGR', 'WH_MGR', 'SE_MGR',
                  'CU_MGR', 'IR_MGR', 'MU_MGR', 'PC_MGR', 'QP'];
const EXEC = ['OWNER', 'CEO', 'COO'];
const st = GF.WWF._dec = GF.WWF._dec || { year: null, req: null, dirs: null, ans: null, busy: false, err: null };
const isExec = () => EXEC.includes((GF.API.user || {}).role);
const bi = (s) => { if (typeof s !== 'string') return ''; const i = s.indexOf(' | ');
  return i < 0 ? s : (GF.state.lang === 'mk' ? s.slice(0, i) : s.slice(i + 3)); };
const DEC = [['approved', 'Одобрено', 'Approved'], ['deferred', 'Одложено', 'Deferred'],
             ['rejected', 'Одбиено', 'Rejected'], ['more_info', 'Потребни се повеќе податоци', 'More information needed']];
const inSt = 'font:inherit;font-size:12.5px;padding:5px 7px;border:1px solid var(--line);border-radius:7px;background:var(--surface-2);color:var(--ink);box-sizing:border-box';

GF.WWF.decLoad = async () => {
  st.busy = true; st.err = null;
  st.year = st.year || Number(GF.facilityToday().slice(0, 4));
  try {
    const [req, dirs, ans] = await Promise.all([
      GF.API._req('GET', `/executive/requests?year=${st.year}`),
      GF.API._req('GET', '/executive/directives'),
      GF.API._req('GET', `/executive/directions?year=${st.year}`),
    ]);
    Object.assign(st, { req, dirs, ans });
  } catch (e) { st.err = e.message; }
  finally { st.busy = false; if (GF.state.view === 'decisions') GF.render.all(); }
};
GF.WWF.decYear = (d) => { st.year = Math.min(2100, Math.max(2000, st.year + d)); st.req = null; GF.WWF.decLoad(); };

GF.WWF.decDecide = async (i) => {
  const r = st.req.requests[i];
  const sel = GF.$(`dec-sel-${i}`), note = GF.$(`dec-note-${i}`);
  if (!sel || !sel.value) return;
  try {
    await GF.API._req('PUT', '/executive/decisions', { request_key: r.request_key, year: st.year,
      decision: sel.value, note: note ? note.value : '' });
    GF.toast(AL('Decided — sent to the department\'s plan', 'Одлучено — испратено во планот на секторот'), 'success');
    GF.WWF.decLoad();
  } catch (e) { GF.toast(e.message, 'error'); }
};

GF.WWF.decAddDirective = async () => {
  const t = GF.$('dir-title');
  if (!t || !t.value.trim()) return;
  try {
    await GF.API._req('POST', '/executive/directives', {
      title: t.value.trim(), description: (GF.$('dir-desc') || {}).value || null,
      department_id: (GF.$('dir-dept') || {}).value || null, owner_role: (GF.$('dir-owner') || {}).value || null,
      due_date: (GF.$('dir-due') || {}).value || null, priority: (GF.$('dir-prio') || {}).value || 'medium' });
    GF.toast(AL('Directive given', 'Насоката е дадена'), 'success');
    GF.WWF.decLoad();
  } catch (e) { GF.toast(e.message, 'error'); }
};

GF.WWF.decDirStatus = async (id, status) => {
  try { await GF.API._req('PATCH', `/executive/directives/${id}`, { status }); GF.WWF.decLoad(); }
  catch (e) { GF.toast(e.message, 'error'); }
};

const card = (title, body) => `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--surface)">
  <b style="font-size:13.5px">${title}</b>${body}</div>`;

GF.views.decisions = function () {
  if (!st.req && !st.busy && !st.err) setTimeout(GF.WWF.decLoad, 0);
  const exec = isExec();
  const head = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 4px 10px">
    <h2 style="margin:0;font-size:19px;font-weight:800;color:var(--ink)">${AL('Decisions and directives', 'Одлуки и насоки')}</h2>
    <div style="flex:1"></div>
    <button class="btn btn-sm" onclick="GF.WWF.decYear(-1)">‹</button><b style="font-size:13px">${st.year || ''}</b>
    <button class="btn btn-sm" onclick="GF.WWF.decYear(1)">›</button></div>`;
  if (st.err) return `<div style="padding:4px 2px 40px">${head}<div style="color:#E5484D">${GF.esc(st.err)}</div></div>`;
  if (!st.req) return `<div style="padding:4px 2px 40px">${head}<div style="color:var(--ink-3)">${AL('Loading…', 'Се вчитува…')}</div></div>`;

  const reqs = st.req.requests.map((r, i) => {
    const d = r.decision;
    const now = d ? `<span style="font-weight:700;color:${d.decision === 'approved' ? 'var(--primary)' : d.decision === 'rejected' ? '#E5484D' : 'var(--ink-2)'}">${GF.esc(bi(d.label))}</span>${d.note ? ` — ${GF.esc(d.note)}` : ''}` : `<span style="color:var(--ink-3)">${AL('waiting since', 'чека од')} ${GF.esc(r.first_seen)}</span>`;
    const ctl = exec ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
        <select id="dec-sel-${i}" style="${inSt}"><option value="">${AL('Decision…', 'Одлука…')}</option>${DEC.map(([v, mk, en]) => `<option value="${v}"${d && d.decision === v ? ' selected' : ''}>${GF.esc(AL(en, mk))}</option>`).join('')}</select>
        <input id="dec-note-${i}" placeholder="${AL('Note', 'Белешка')}" value="${GF.esc(d ? d.note : '')}" style="${inSt};flex:1;min-width:160px">
        <button class="btn btn-sm btn-primary" onclick="GF.WWF.decDecide(${i})">${AL('Decide', 'Одлучи')}</button></div>` : '';
    return `<div style="padding:8px 0;border-top:1px solid var(--line)">
      <div style="font-size:11.5px;color:var(--ink-3)">${GF.esc(AL(r.department_name, r.department_name_mk || r.department_name))} · ${GF.esc(r.source === 'issue' ? AL('weekly issue', 'неделен проблем') : r.source)}</div>
      <div style="font-size:13px">${GF.esc(r.text)}</div><div style="font-size:12.5px">${now}</div>${ctl}</div>`;
  }).join('') || `<div style="font-size:12.5px;color:var(--ink-3)">${AL('No requests this year.', 'Нема барања оваа година.')}</div>`;
  const counts = `<span style="font-size:12px;color:var(--ink-3);margin-left:8px">${st.req.counts.undecided} ${AL('undecided of', 'неодлучени од')} ${st.req.counts.requests}</span>`;

  const deptOpts = (GF.DEPTS || []).map(d => `<option value="${GF.esc(d.id)}">${GF.esc(GF.depName ? GF.depName(d.id) : d.name)}</option>`).join('');
  const form = exec ? `<div style="display:grid;grid-template-columns:2fr 1fr 1fr 1fr 1fr auto;gap:6px;margin-top:8px;align-items:center">
      <input id="dir-title" placeholder="${AL('Task or directive', 'Задача или насока')}" style="${inSt}">
      <select id="dir-dept" style="${inSt}"><option value="">${AL('All departments', 'Сите сектори')}</option>${deptOpts}</select>
      <input id="dir-owner" placeholder="${AL('Responsible (role)', 'Одговорен (улога)')}" style="${inSt}">
      <input id="dir-due" type="date" style="${inSt}">
      <select id="dir-prio" style="${inSt}"><option value="high">${AL('High', 'Висок')}</option><option value="medium" selected>${AL('Medium', 'Среден')}</option><option value="low">${AL('Low', 'Низок')}</option></select>
      <button class="btn btn-sm btn-primary" onclick="GF.WWF.decAddDirective()">${AL('Give', 'Дај')}</button>
      <textarea id="dir-desc" rows="1" placeholder="${AL('Description (optional)', 'Опис (по избор)')}" style="${inSt};grid-column:1/-1"></textarea></div>` : '';
  const dname = (id) => { if (!id) return AL('All departments', 'Сите сектори'); const d = (GF.DEPTS || []).find(x => x.id === id); return d ? (GF.depName ? GF.depName(id) : d.name) : '—'; };
  const dirs = (st.dirs || []).map(d => `<div style="display:flex;gap:8px;align-items:center;padding:6px 0;border-top:1px solid var(--line);font-size:12.5px">
      <div style="flex:1"><b>${GF.esc(d.title)}</b>${d.description ? ` — ${GF.esc(d.description)}` : ''}
        <div style="color:var(--ink-3);font-size:11.5px">${GF.esc(dname(d.department_id))}${d.owner_role ? ' · ' + GF.esc(d.owner_role) : ''}${d.due_date ? ' · ' + AL('due', 'рок') + ' ' + GF.esc(d.due_date) : ''} · ${GF.esc(d.priority)}</div></div>
      ${exec ? `<select style="${inSt}" data-id="${GF.esc(d.id)}" onchange="GF.WWF.decDirStatus(this.dataset.id, this.value)">${[['open', 'Open', 'Отворено'], ['in_progress', 'In progress', 'Во тек'], ['completed', 'Completed', 'Завршено']].map(([v, en, mk]) => `<option value="${v}"${d.status === v ? ' selected' : ''}>${AL(en, mk)}</option>`).join('')}</select>` : `<span>${GF.esc(d.status)}</span>`}
    </div>`).join('') || `<div style="font-size:12.5px;color:var(--ink-3)">${AL('No directives yet.', 'Сè уште нема насоки.')}</div>`;
  const ans = (st.ans || []).map(a => `<tr><td style="padding:4px 6px">${GF.esc(AL(a.department_name, a.department_name_mk || a.department_name))}</td>
      <td style="padding:4px 6px">${GF.esc(bi(a.direction || ''))}</td><td style="padding:4px 6px">${GF.esc(a.answer || '—')}</td>
      <td style="padding:4px 6px">${GF.esc(bi(a.state || ''))}</td></tr>`).join('');
  return `<div id="decisions-view" style="padding:4px 2px 40px">${head}
    ${card(AL('Requests to management', 'Барања до управата') + counts, reqs)}
    ${card(AL('Tasks and directives', 'Задачи и насоки'), form + dirs)}
    ${card(AL('Management directions and the departments\' answers', 'Насоки од управата и одговорите на секторите'),
      ans ? `<div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%;font-size:12.5px;margin-top:6px"><tr>${[AL('Department', 'Сектор'), AL('Direction', 'Насока'), AL('Answer', 'Одговор'), AL('State', 'Состојба')].map(h => `<th style="text-align:left;padding:4px 6px;color:var(--ink-2);border-bottom:1px solid var(--line)">${h}</th>`).join('')}</tr>${ans}</table></div>`
          : `<div style="font-size:12.5px;color:var(--ink-3)">—</div>`)}
  </div>`;
};

GF.WWF._registerFullPageView({
  key: 'decisions', icon: 'shield', label: () => AL('Decisions', 'Одлуки'),
  guard: () => ELEVATED.includes((GF.API.user || {}).role),
  insertBefore: 'report',
});
})();
