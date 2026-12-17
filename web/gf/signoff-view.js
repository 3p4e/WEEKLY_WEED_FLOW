/* ══════════════════════════════════════════════════════════════════════
   Three-step sign-off of a department's weekly report — Phase 4 / decision
   D4 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

   The department workbooks close a week with three lines — Prepared,
   Reviewed, Approved — each labelled with the role that signs it (QC is
   approved by the QP, Warehouse by the Logistics Manager …). In WWF each
   line is an authenticated act: the signer re-enters their password
   (backend app/api/signoffs.py).

   Two surfaces:
   • the report-document panel (document-view.js): for a department report
     that signs in three steps, "Lock & submit" is replaced by the lines —
     signing "Prepared" submits and locks the week;
   • the "Sign-off" view: the reports waiting for a line you may sign, each
     with the report itself (its standalone HTML export, which signers may
     read even outside their department) and the sign form. QA reviews every
     department's report from here.
   ════════════════════════════════════════════════════════════════════ */
(function () {
const ELEVATED = ['ADMIN', 'OWNER', 'CEO', 'COO', 'QA_MGR', 'QC_MGR', 'PR_MGR', 'WH_MGR', 'SE_MGR',
                  'CU_MGR', 'IR_MGR', 'MU_MGR', 'PC_MGR', 'QP'];
const so = GF.WWF._so = GF.WWF._so || { byDoc: {}, form: null, inbox: null, pick: null, html: {}, busy: false };

const bi = (s) => {
  if (typeof s !== 'string') return '';
  const i = s.indexOf(' | ');
  return i < 0 ? s : (GF.state.lang === 'mk' ? s.slice(0, i) : s.slice(i + 3));
};
const when = (iso) => { try { return new Date(iso).toLocaleString(GF.state.lang === 'mk' ? 'mk-MK' : 'en-GB',
  { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso; } };
const inSt = 'font:inherit;font-size:12.5px;padding:6px 8px;border:1px solid var(--line);border-radius:7px;background:var(--surface-2);color:var(--ink);box-sizing:border-box';

GF.WWF.soLoad = async (docId, force) => {
  if (!docId) return null;
  if (!force && so.byDoc[docId] && so.byDoc[docId].state) return so.byDoc[docId].state;
  so.byDoc[docId] = so.byDoc[docId] || {};
  try {
    so.byDoc[docId].state = await GF.API._req('GET', `/reports/documents/${docId}/signoff`);
    so.byDoc[docId].err = null;
  } catch (e) {
    so.byDoc[docId].err = e.message;
  }
  return so.byDoc[docId].state;
};

// The lines of one report, with the sign / reopen forms when they are open.
GF.WWF.soPanel = (docId) => {
  const entry = so.byDoc[docId] || {};
  const s = entry.state;
  if (entry.err) return `<div style="color:#E5484D;font-size:12.5px">${GF.esc(entry.err)}</div>`;
  if (!s || !s.applies) return '';
  const f = so.form && so.form.docId === docId ? so.form : null;
  const lines = s.lines.map(ln => {
    const sig = ln.signoff;
    const mark = sig ? '✔' : (ln.step === s.next_step ? '…' : '○');
    const who = sig
      ? `<div style="font-size:12.5px">${GF.esc(sig.signer_name)} <span style="color:var(--ink-3)">(${GF.esc(sig.signer_role)}) · ${GF.esc(when(sig.signed_at))}</span></div>
         <div style="font-size:11.5px;color:var(--ink-3)">${GF.esc(bi(sig.statement))}</div>`
      : `<div style="font-size:12px;color:var(--ink-3)">${ln.can_sign ? AL('Your turn to sign', 'Ваш ред е да потпишете') : AL('Not signed yet', 'Сè уште не е потпишано')}</div>`;
    const btn = ln.can_sign && !(f && f.kind === 'sign')
      ? `<button class="btn btn-sm btn-primary" onclick="GF.WWF.soOpen('${docId}','sign','${ln.step}')">${AL('Sign this line', 'Потпишете го овој ред')}</button>` : '';
    return `<div style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid var(--line)">
      <div style="width:22px;text-align:center;font-weight:800;color:${sig ? 'var(--primary)' : 'var(--ink-3)'}">${mark}</div>
      <div style="flex:1;min-width:0"><div style="font-weight:700;font-size:12.5px">${GF.esc(bi(ln.label))}</div>${who}</div>${btn}</div>`;
  }).join('');
  let form = '';
  if (f && f.kind === 'sign') {
    const checks = s.status === 'draft' && (s.checks || []).length
      ? `<div style="margin:6px 0;font-size:12px"><b>${AL('Before submitting, check:', 'Пред да поднесете, проверете:')}</b>
           <ul style="margin:4px 0 0 18px">${s.checks.map(c => `<li>${GF.esc(bi(c))}</li>`).join('')}</ul>
           <div style="color:var(--ink-3)">${AL('These are warnings; they do not block the submission.', 'Ова се предупредувања; не го спречуваат поднесувањето.')}</div></div>` : '';
    const note = f.step === 'prepared'
      ? `<div style="font-size:12px;color:var(--ink-2)">${AL('Signing as prepared submits this week\'s report and locks it, with its registers.', 'Потпишувањето како „Подготвено“ го поднесува извештајот за неделата и го заклучува, заедно со регистрите.')}</div>` : '';
    form = `<div style="margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:9px;background:var(--surface-2)">
      <div style="font-size:12.5px;font-weight:700;margin-bottom:4px">“${GF.esc(bi((s.statements || {})[f.step] || ''))}”</div>
      ${note}${checks}
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px">
        <input id="so-pw" type="password" autocomplete="current-password" placeholder="${AL('Enter your password to sign', 'Внесете ја лозинката за да потпишете')}" style="${inSt};flex:1;min-width:180px"
          onkeydown="if(event.key==='Enter')GF.WWF.soSign()">
        <button class="btn btn-sm btn-primary" onclick="GF.WWF.soSign()">${AL('Sign', 'Потпиши')}</button>
        <button class="btn btn-sm" onclick="GF.WWF.soClose()">${AL('Cancel', 'Откажи')}</button>
      </div></div>`;
  } else if (f && f.kind === 'reopen') {
    form = `<div style="margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:9px;background:var(--surface-2)">
      <textarea id="so-reason" rows="2" placeholder="${AL('Reason for reopening (at least 10 characters)', 'Причина за повторно отворање (најмалку 10 знаци)')}" style="${inSt};width:100%"></textarea>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px">
        <input id="so-pw" type="password" autocomplete="current-password" placeholder="${AL('Password', 'Лозинка')}" style="${inSt};flex:1;min-width:160px">
        <button class="btn btn-sm" style="border-color:#E5484D;color:#E5484D" onclick="GF.WWF.soReopen()">${AL('Reopen the report', 'Повторно отворете го извештајот')}</button>
        <button class="btn btn-sm" onclick="GF.WWF.soClose()">${AL('Cancel', 'Откажи')}</button>
      </div></div>`;
  }
  const reopenBtn = s.can_reopen && !f
    ? `<button class="btn btn-sm" onclick="GF.WWF.soOpen('${docId}','reopen')">${AL('Reopen the report', 'Повторно отворете го извештајот')}</button>` : '';
  const sup = (s.superseded || []).length
    ? `<details style="margin-top:6px;font-size:12px"><summary style="cursor:pointer;color:var(--ink-3)">${AL('Signatures superseded by a reopening', 'Потписи ставени вон сила со повторно отворање')} (${s.superseded.length})</summary>
        ${s.superseded.map(x => `<div style="padding:2px 0">${GF.esc(bi(x.role_label))}: ${GF.esc(x.signer_name)} · ${GF.esc(when(x.signed_at))} — <i>${GF.esc(x.superseded_reason || '')}</i></div>`).join('')}</details>` : '';
  const log = (s.events || []).length
    ? `<details style="margin-top:6px;font-size:12px"><summary style="cursor:pointer;color:var(--ink-3)">${AL('Week log', 'Дневник на неделата')}</summary>
        ${s.events.map(e => `<div style="padding:2px 0">${GF.esc(when(e.at))} · ${GF.esc(e.actor_name || '')} · ${e.action === 'reopened'
          ? AL('reopened', 'повторно отворено') + ': ' + GF.esc(e.reason || '')
          : AL('signed', 'потпишано') + ' — ' + GF.esc(bi((e.detail || {}).label || ''))}</div>`).join('')}</details>` : '';
  return `<div class="so-panel" style="margin:12px 0;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface)">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <b style="font-size:13.5px">${AL('Sign-off of this report', 'Потпишување на извештајот')}</b>
      <span style="font-size:11.5px;color:var(--ink-3)">${s.status === 'locked' ? AL('submitted', 'поднесен') : AL('draft', 'нацрт')}</span>
      <div style="flex:1"></div>${reopenBtn}</div>
    ${lines}${form}${sup}${log}</div>`;
};

GF.WWF.soOpen = (docId, kind, step) => {
  so.form = { docId, kind, step };
  GF.WWF._soRerender();
  setTimeout(() => { const el = GF.$(kind === 'reopen' ? 'so-reason' : 'so-pw'); if (el) el.focus(); }, 30);
};
GF.WWF.soClose = () => { so.form = null; GF.WWF._soRerender(); };

GF.WWF.soSign = async () => {
  const f = so.form; const pw = GF.$('so-pw');
  if (!f || !pw || !pw.value) return;
  try {
    const r = await GF.API._req('POST', `/reports/documents/${f.docId}/sign`, { step: f.step, password: pw.value });
    pw.value = '';
    so.form = null;
    GF.toast(AL('Signed', 'Потпишано'), 'success');
    if (r && r.status === 'locked' && GF.WWF._doc && GF.WWF._doc.data && GF.WWF._doc.data.id === f.docId) {
      GF.WWF._doc.data.status = 'locked';
    }
    await GF.WWF.soLoad(f.docId, true);
    so.inbox = null; so.html[f.docId] = null;
  } catch (e) {
    pw.value = '';
    GF.toast(e.message, 'error');
  }
  GF.WWF._soRerender();
};

GF.WWF.soReopen = async () => {
  const f = so.form; const pw = GF.$('so-pw'); const rs = GF.$('so-reason');
  if (!f || !pw || !rs) return;
  if ((rs.value || '').replace(/\s/g, '').length < 10) {
    GF.toast(AL('Give a reason of at least 10 characters', 'Наведете причина од најмалку 10 знаци'), 'warn');
    return;
  }
  try {
    await GF.API._req('POST', `/reports/documents/${f.docId}/reopen`, { reason: rs.value.trim(), password: pw.value });
    so.form = null;
    GF.toast(AL('Report reopened', 'Извештајот е повторно отворен'), 'success');
    if (GF.WWF._doc && GF.WWF._doc.data && GF.WWF._doc.data.id === f.docId) GF.WWF._doc.data.status = 'draft';
    await GF.WWF.soLoad(f.docId, true);
    so.inbox = null; so.html[f.docId] = null;
  } catch (e) {
    pw.value = '';
    GF.toast(e.message, 'error');
  }
  GF.WWF._soRerender();
};

GF.WWF._soRerender = () => {
  if (GF.state.view === 'signoffs') GF.render.all();
  else if (GF.WWF._renderDocPanel) GF.WWF._renderDocPanel();
};

/* ── the report-document panel: lines instead of "Lock & submit" ── */
if (GF.WWF._renderDocPanel && !GF.WWF.__soWrapped) {
  const _render = GF.WWF._renderDocPanel;
  GF.WWF._renderDocPanel = function () {
    _render();
    const ds = GF.WWF._doc, el = GF.$('report-doc');
    const id = ds && ds.data && ds.data.id;
    if (!el || !id || ds.data.kind !== 'report') return;
    const entry = so.byDoc[id];
    if (!entry || (entry.state && entry.state.status !== ds.data.status && !entry.loading)) {
      so.byDoc[id] = Object.assign(entry || {}, { loading: true });
      GF.WWF.soLoad(id, true).then(() => { so.byDoc[id].loading = false; GF.WWF._renderDocPanel(); });
      return;
    }
    if (!entry.state || !entry.state.applies) return;
    // this report is submitted by signing it, not by the single lock
    el.querySelectorAll('button[onclick*="lockDocument"]').forEach(b => b.remove());
    const card = el.firstElementChild;
    if (card) card.insertAdjacentHTML('beforeend', `<div style="padding:0 14px 12px">${GF.WWF.soPanel(id)}</div>`);
  };
  GF.WWF.__soWrapped = true;
}

/* ── the Sign-off view: reports waiting for your signature ── */
GF.WWF.soLoadInbox = async () => {
  so.busy = true;
  try { so.inbox = await GF.API._req('GET', '/reports/documents/signoffs/inbox'); so.err = null; }
  catch (e) { so.err = e.message; so.inbox = []; }
  finally { so.busy = false; if (GF.state.view === 'signoffs') GF.render.all(); }
};

GF.WWF.soPick = async (docId) => {
  so.pick = docId; so.form = null;
  await GF.WWF.soLoad(docId, true);
  if (!so.html[docId]) {
    try {
      const res = await fetch(GF.API.base + `/reports/documents/${docId}/export.html`, { headers: GF.API._headers() });
      so.html[docId] = res.ok ? await res.text() : `<p>${res.status}</p>`;
    } catch (e) { so.html[docId] = `<p>${GF.esc(e.message)}</p>`; }
  }
  if (GF.state.view === 'signoffs') GF.render.all();
};

GF.views.signoffs = function () {
  if (so.inbox === null && !so.busy) setTimeout(GF.WWF.soLoadInbox, 0);
  const items = so.inbox || [];
  const list = items.length
    ? items.map(i => `<button class="btn" style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;text-align:left;margin:4px 0;${so.pick === i.document_id ? 'border-color:var(--primary)' : ''}"
          onclick="GF.WWF.soPick('${i.document_id}')">
          <b style="font-size:13px">${GF.esc(AL(i.department_name, i.department_name_mk || i.department_name))} · ${GF.esc(i.week)}</b>
          <span style="font-size:11.5px;color:var(--ink-3)">${GF.esc(bi(i.label))}</span></button>`).join('')
    : `<div style="font-size:13px;color:var(--ink-3)">${so.busy ? AL('Loading…', 'Се вчитува…') : AL('Nothing is waiting for your signature.', 'Ништо не чека на ваш потпис.')}</div>`;
  const pick = so.pick
    ? `${GF.WWF.soPanel(so.pick)}
       ${so.html[so.pick] ? `<iframe title="${AL('The report', 'Извештајот')}" sandbox="allow-scripts" style="width:100%;height:70vh;border:1px solid var(--line);border-radius:10px;background:#fff" srcdoc="${GF.esc(so.html[so.pick])}"></iframe>` : ''}`
    : '';
  return `<div id="signoffs-view" style="padding:4px 2px 40px">
    <div style="display:flex;align-items:center;gap:8px;margin:6px 4px 10px">
      <h2 style="margin:0;font-size:19px;font-weight:800;color:var(--ink)">${AL('Waiting for your signature', 'Се чека вашиот потпис')}</h2>
      <div style="flex:1"></div><button class="btn btn-sm" onclick="GF.WWF._so.inbox=null;GF.WWF.soLoadInbox()">${AL('Refresh', 'Освежи')}</button></div>
    <div style="display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:14px;align-items:start">
      <div>${list}</div><div>${pick}</div></div></div>`;
};

GF.WWF._registerFullPageView({
  key: 'signoffs', icon: 'award', label: () => AL('Sign-off', 'Потпишување'),
  guard: () => ELEVATED.includes((GF.API.user || {}).role),
  insertBefore: 'report',
});
})();
