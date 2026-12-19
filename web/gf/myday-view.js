/* myday-view.js — the personal "today" screen (mockup my-day.html).
   For EVERYONE, operators most of all: today's agenda (tasks scheduled on
   today's weekday or due today), completed-earlier group, pending
   acknowledgments with inline accept/decline, and a small KPI band.

   All agenda data comes from the already-loaded week board (GF.state.tasks
   scoped to me); acknowledgments ride the same /approvals/pending aggregate
   the Approvals view uses (the `mine` list is role-free). */

(function () {
  GF.WWF._myday = { acks: null, week: null, weekAt: 0 };

  const meId = () => (GF.API.user || {}).id;
  const myTasks = () => {
    const me = meId();
    return GF.weekTasks(GF.calendar.todayId)
      .filter(t => t.owner === me || (t.helpers || []).includes(me));
  };
  const isToday = (t) =>
    (t.days || []).includes(GF.todayDay) || (t.due && t.due === GF.facilityToday());
  // A done task only belongs in the "completed today" group if it genuinely
  // completed today. The old fallback (`completed_date ? … : true`) treated a
  // MISSING completed_date as an automatic match for today, so a task that
  // finished days ago but never got a completed_date recorded (or was
  // imported without one) would keep surfacing under "today" forever. Tasks
  // carry no updated_at client-side (integrate.js's transform() never maps
  // one — see GF.WWF.transform in integrate.js) to fall back to, so an absent
  // completed_date now excludes the task from today's done bucket entirely,
  // the same "no date → not today" convention isToday() above already uses
  // for `t.due`.
  const doneToday = (t) => t.status === 'done' && t.completed_date === GF.facilityToday();

  const prPill = (t) => (t.pr === 'critical' || t.pr === 'high')
    ? `<span class="prtag ${t.pr}">${GF.prLabel(t.pr)}</span>` : '';

  const row = (t) => {
    const d = GF.dep(t.dept);
    return `
    <div class="md-task${t.status === 'done' ? ' is-done' : ''}">
      <button class="check ${t.status === 'done' ? 'done' : ''}"
        onclick="event.stopPropagation();GF.toggleDone('${t.id}')">${t.status === 'done' ? GF.icon('check', 'icon', 'var(--text-on-primary)') : ''}</button>
      <div class="md-b" onclick="GF.WWF.openWorklog&&GF.WWF.openWorklog('${t.id}')">
        <div class="md-t">${GF.esc(t.title)}</div>
        <div class="md-m">
          <span class="dn" style="color:${d.color}">${GF.esc(GF.depAbbr(t.dept))}</span>
          ${t.due ? `<span class="md-due${t.due < GF.facilityToday() && t.status !== 'done' ? ' overdue' : ''}">${GF.icon('calendar', 'icon')}${GF.esc(t.due)}</span>` : ''}
          ${prPill(t)}
          ${GF.progress(t) > 0 ? `<span class="tp-val">${GF.progress(t)}%</span>` : ''}
        </div>
      </div>
      <span class="pill s-${t.status}" onclick="event.stopPropagation();GF.pickStatus('${t.id}')">
        <span class="dot" style="background:currentColor;opacity:.7"></span>${GF.statusLabel(t.status)}</span>
    </div>`;
  };

  const loadAcks = async () => {
    try {
      const p = await GF.API.approvalsPending();
      GF.WWF._myday.acks = (p && p.mine) || [];
    } catch (e) { GF.WWF._myday.acks = []; }
    if (GF.state.view === 'myday') GF.render.all();
  };

  // "This week" (GET /me/week): what is mine across the week, in one place —
  // overdue and blocked tasks of any week, the reports waiting for my
  // signature, and my department's report as steps. It only reads and links;
  // every action stays on the screen that owns it. Re-read after a minute so
  // the panel is current when a person comes back to it.
  const loadWeek = async () => {
    const st = GF.WWF._myday;
    st.weekAt = Date.now();
    try { st.week = await GF.API._req('GET', '/me/week'); } catch (e) { st.week = st.week || false; }
    if (['myday', 'depthome', 'exec'].includes(GF.state.view)) GF.render.all();
  };
  // The same panel on the department home and the executive overview: it is read (again after a
  // minute) by whichever of the three screens is open.
  GF.WWF.weekPanel = () => {
    const st = GF.WWF._myday;
    if (GF.API.token && Date.now() - st.weekAt > 60000) loadWeek();
    return weekBlock(st.week);
  };
  // the workbooks write labels as "Macedonian | English"
  const bi = (x) => { const p = String(x || '').split(' | '); return p.length === 2 ? (GF.state.lang === 'mk' ? p[0] : p[1]) : String(x || ''); };
  // "Prepared (QC Manager)" → "QC Manager": the step already says what is done, the line says by whom
  const who = (label) => { const t = bi(label), m = /\(([^()]+)\)\s*$/.exec(t); return m ? m[1] : t; };
  const dm = (iso) => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : '';
  const weekBlock = (w) => {
    if (!w) return '';
    const go = (view, n, en, mk, color) => n ? `<button class="btn btn-sm" data-mw="${view}" style="border-color:${color};color:${color}"
        onclick="GF.setView('${view}')"><b>${n}</b> ${AL(en, mk)}</button>` : '';
    const chips = [
      go('mywork', w.tasks.overdue, 'overdue', 'со поминат рок', 'var(--red)'),
      go('mywork', w.tasks.blocked, 'blocked', 'блокирани', 'var(--red)'),
      go('signoffs', (w.signatures || []).length, 'waiting for your signature', 'чекаат ваш потпис', 'var(--amber)'),
    ].join('');
    // executives: the week across the departments, and what waits for their decision
    let exec = '';
    const x = w.executive;
    if (x) {
      const late = (x.not_submitted || []).map(d => GF.esc(AL(d.name, d.name_mk || d.name))).join(', ');
      const overdue = (x.late || []).map(d => GF.esc(AL(d.name, d.name_mk || d.name))).join(', ');   // deadline passed
      exec = `<div id="mw-exec" style="margin-top:8px;font-size:12.5px;color:var(--ink-2)">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <span><b>${x.submitted}</b> / ${x.departments} ${AL('departments have submitted', 'сектори поднеле')} · <b>${x.approved}</b> ${AL('approved', 'одобрени')}</span>
            ${x.undecided ? `<button class="btn btn-sm" data-mw="decisions" style="border-color:var(--amber);color:var(--amber)" onclick="GF.setView('decisions')"><b>${x.undecided}</b> ${AL('requests waiting for a decision', 'барања чекаат одлука')}</button>` : ''}
            <button class="btn btn-sm" data-mw-act="execreport" onclick="GF.setView('execreport')">${AL('Open the executive report', 'Отвори го извршниот извештај')}</button>
          </div>
          ${late && !(x.late_is_this_week && overdue) ? `<div style="margin-top:4px;color:var(--ink-3)">${AL('Not submitted yet', 'Сè уште не поднеле')}: ${late}</div>` : ''}
          ${overdue ? `<div id="mw-exec-late" style="margin-top:4px;color:var(--red);font-weight:600">${AL('Late', 'Доцнат')} (${GF.esc(x.late_week)}): ${overdue}</div>` : ''}
        </div>`;
    }
    let steps = '';
    const r = w.report;
    if (r) {
      const names = { prepared: AL('Prepared', 'Подготвено'), reviewed: AL('Reviewed', 'Прегледано'), approved: AL('Approved', 'Одобрено') };
      const filled = r.rows > 0 || r.status !== 'none';
      const list = [{ t: AL('Fill the registers', 'Пополнете ги регистрите'), done: filled, sub: r.rows ? `${r.rows} ${AL('rows', 'редови')}` : '' }]
        .concat(r.steps
          ? r.steps.map(x => ({ t: names[x.step] || x.step, done: !!x.signed_by, sub: GF.esc(x.signed_by || who(x.label)), next: r.next === x.step }))
          : [{ t: AL('Submitted', 'Поднесено'), done: r.status === 'locked', sub: '', next: r.status === 'draft' }]);
      if (!filled) list[0].next = true;
      const action = !filled || r.status === 'none'
        ? `<button class="btn btn-sm btn-primary" data-mw-act="registers" onclick="GF.setView('registers')">${AL('Open the registers', 'Отвори ги регистрите')}</button>
           <button class="btn btn-sm" data-mw-act="report" onclick="GF.setView('report')">${AL('Open the report', 'Отвори го извештајот')}</button>`
        : r.mine ? `<button class="btn btn-sm btn-primary" data-mw-act="sign" onclick="GF.setView('signoffs')">${AL('Sign your line', 'Потпишете го вашиот ред')}</button>`
        : r.next ? `<span style="font-size:12px;color:var(--ink-3)">${AL('Waiting for', 'Се чека')}: ${GF.esc(who((r.steps.find(x => x.step === r.next) || {}).label))}</span>`
        : `<span style="font-size:12px;color:var(--green)">✓ ${AL('This week\'s report is complete', 'Извештајот за оваа недела е завршен')}</span>`;
      steps = `<div class="mw-steps" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 8px">${list.map((x, i) => `
          <div class="mw-step" data-done="${x.done ? 1 : 0}" data-next="${x.next && !x.done ? 1 : 0}" style="flex:1;min-width:120px;border:1px solid ${x.next && !x.done ? 'var(--primary)' : 'var(--line)'};border-radius:8px;padding:6px 8px;background:var(--surface-2)">
            <div style="font-size:12.5px;font-weight:600;color:${x.done ? 'var(--green)' : 'var(--ink)'}">${x.done ? '✓' : i + 1 + '.'} ${x.t}</div>
            <div style="font-size:11px;color:var(--ink-3);min-height:14px">${x.sub || ''}</div>
          </div>`).join('')}</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${action}</div>`;
      // Friday 14:00 has passed without a submitted report: this week's, or last week's still open
      if (r.late) steps = `<div id="mw-late" style="margin-top:8px;color:var(--red);font-weight:600;font-size:12.5px">⚠ ${AL('This week\'s report is late — it was due on Friday by 14:00', 'Извештајот за оваа недела доцни — рокот беше петок до 14:00')}</div>` + steps;
      else if (r.last_week) steps = `<div id="mw-late" style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:var(--red);font-weight:600;font-size:12.5px">⚠ ${AL(`Last week's report (${r.last_week.period}) was not submitted`, `Извештајот од минатата недела (${r.last_week.period}) не е поднесен`)}
          <button class="btn btn-sm" data-mw-act="lastweek" onclick="GF.setView('report')">${AL('Open the report', 'Отвори го извештајот')}</button></div>` + steps;
    }
    if (!chips && !steps && !exec) return '';
    return `<div class="panel" id="md-week" style="margin-bottom:12px">
        <div class="panel-head"><span class="ttl">${AL('This week', 'Оваа недела')}</span>
          <span class="cnt" title="${AL('The report is due on Friday by 14:00', 'Извештајот се поднесува во петок до 14:00')}">${AL('report due', 'извештај до')} ${dm(w.deadline)} 14:00</span></div>
        <div class="panel-body" style="padding:8px 14px 12px">
          ${chips ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${chips}</div>` : ''}${steps}${exec}
        </div>
      </div>`;
  };

  GF.views.myday = () => {
    const st = GF.WWF._myday;
    if (st.acks === null) { st.acks = undefined; loadAcks(); }
    const mine = myTasks();
    const today = mine.filter(isToday);
    const open = today.filter(t => t.status !== 'done')
      .sort((a, b) => ['critical', 'high', 'medium', 'low'].indexOf(a.pr) - ['critical', 'high', 'medium', 'low'].indexOf(b.pr));
    const done = mine.filter(t => isToday(t) && doneToday(t));
    const acks = Array.isArray(st.acks) ? st.acks : [];
    const kpi = (v, l, c) => `<div class="kpi"><div class="kpi-v" style="color:${c}">${v}</div><div class="kpi-l">${l}</div></div>`;

    // ── Greeting hero (evolves the plain view-head for this personal screen,
    //    mirroring mockup my-day.html): time-of-day greeting + the current
    //    user's first name, today's date, and how many tasks are still open.
    //    The name/role come straight from the signed-in user already in state;
    //    no invented data. Hour is a plain local read — this view isn't part of
    //    any date-sensitive test contract, so there's no Date determinism trap. */
    const hr = new Date().getHours();
    const greet = hr < 12 ? AL('Good morning', 'Добро утро')
      : hr < 18 ? AL('Good afternoon', 'Добар ден')
        : AL('Good evening', 'Добра вечер');
    const meP = GF.PEOPLE[meId()] || {};
    const fullName = meP.name || (GF.API.user || {}).full_name || (GF.API.user || {}).username || '';
    const first = GF.esc(String(fullName).trim().split(/\s+/)[0] || '');
    const hello = first ? `${greet}, ${first}` : greet;
    // The greeting names the FACILITY's day — the reader's browser may be in
    // another zone, and My Day's "today" tasks are matched on the facility day.
    let dstr;
    try {
      const tz = GF.facilityTZ ? GF.facilityTZ() : '';
      dstr = new Intl.DateTimeFormat(GF.state.lang === 'mk' ? 'mk-MK' : 'en-US',
        { ...(tz ? { timeZone: tz } : {}), weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
    } catch (e) {
      dstr = new Date().toLocaleDateString(GF.state.lang === 'mk' ? 'mk-MK' : 'en-US',
        { weekday: 'long', month: 'long', day: 'numeric' });
    }
    const deck = open.length === 1
      ? AL('1 task on deck', '1 задача на ред')
      : `${open.length} ${AL('tasks on deck', 'задачи на ред')}`;
    // ⌘K affordance → the EXISTING command palette (GF.cmdk.open in cmdk.js),
    // guarded the same way sibling inline handlers guard optional globals.
    const hero = `
      <div class="md-hero">
        <div>
          <div class="md-hero__hi">${hello}</div>
          <div class="md-hero__sub">${GF.esc(dstr)} · ${GF.esc(deck)}</div>
        </div>
        <button type="button" class="md-hero__cmd" onclick="GF.cmdk&&GF.cmdk.open()"
          title="${AL('Open command palette', 'Отвори командна палета')}">
          ${GF.icon('search')}<span>${AL('Jump to anything', 'Скокни до било што')}</span><kbd>⌘K</kbd>
        </button>
      </div>`;

    // ── 7-day strip: this week (the same week `mine` is scoped to), one cell
    //    per weekday with the count of MY tasks landing on it — via t.days
    //    membership or a due date on that day — rendered as capped dots. Today
    //    is highlighted. Derived entirely from tasks already in state. */
    const wk = (GF.calendar.weeks || [])[GF.calendar.todayId];
    let strip = '';
    if (wk && wk.start) {
      const todayIso = GF.facilityToday();
      const cells = GF.DAYS.map((d, i) => {
        const dt = new Date(wk.start); dt.setDate(wk.start.getDate() + i);
        const iso = GF.localDateStr(dt);
        const cnt = mine.filter(t => (t.days || []).includes(d) || (t.due && t.due === iso)).length;
        const dots = Array.from({ length: Math.min(cnt, 6) }, () => '<i></i>').join('');
        const on = iso === todayIso;
        const lbl = cnt === 1 ? AL('1 task', '1 задача') : `${cnt} ${AL('tasks', 'задачи')}`;
        return `<div class="md-day${on ? ' is-today' : ''}" title="${GF.esc(GF.dayLabel(d))} · ${GF.esc(lbl)}">
          <div class="md-day__dn">${GF.esc(GF.dayLabel(d))}</div>
          <div class="md-day__dd">${dt.getDate()}</div>
          <div class="md-day__dots">${dots}</div>
        </div>`;
      }).join('');
      strip = `<div class="md-strip">${cells}</div>`;
    }
    const ackBlock = acks.length ? `
      <div class="panel" style="margin-bottom:12px">
        <div class="panel-head"><span class="ttl">${AL('Awaiting your acknowledgment', 'Чека ваша потврда')}</span><span class="cnt">${acks.length}</span></div>
        <div class="panel-body" style="padding:6px 14px 12px">${acks.map(x => `
          <div class="apv-row">
            <span class="fs-dot" style="background:var(--orange)"></span>
            <div class="apv-b"><div class="apv-t">${GF.esc(x.title)}</div>
              <div class="apv-sub">${AL('assigned by', 'доделено од')} ${GF.esc((GF.PEOPLE[x.assigned_by] || {}).name || '—')}</div></div>
            <button class="btn btn-sm btn-primary" onclick="GF.WWF.mdAck('${x.task_id}',true)">✓ ${AL('Accept', 'Прифати')}</button>
            <button class="btn btn-sm" onclick="GF.WWF.mdAck('${x.task_id}',false)">${AL('Decline', 'Одбиј')}</button>
          </div>`).join('')}</div>
      </div>` : '';
    return hero + strip + `
      <div class="dash-kpis">
        ${kpi(open.length, AL('Open today', 'Отворени денес'), open.length ? 'var(--orange)' : 'var(--green)')}
        ${kpi(done.length, GF.t('done_count'), 'var(--green)')}
        ${kpi(acks.length, AL('To acknowledge', 'За потврда'), acks.length ? 'var(--amber)' : 'var(--green)')}
        ${kpi(mine.filter(t => t.status === 'stuck').length, GF.t('stuck'), 'var(--red)')}
      </div>
      ${GF.WWF.weekPanel()}
      ${ackBlock}
      <div class="panel">
        <div class="panel-head"><span class="ttl">${AL('Today', 'Денес')} · ${GF.dayLabel(GF.todayDay)}</span><span class="cnt">${open.length}</span></div>
        <div class="panel-body" style="padding:6px 14px 12px">
          ${open.map(row).join('') || `<div class="fr-empty" style="padding:6px 0">${AL('Nothing scheduled for today.', 'Ништо закажано за денес.')}</div>`}
          ${done.length ? `<div class="nav-group" style="padding:12px 0 4px">${AL('Completed earlier', 'Завршено претходно')}</div>${done.map(row).join('')}` : ''}
        </div>
      </div>`;
  };

  GF.WWF.mdAck = async (taskId, accepted) => {
    let reason = null;
    if (!accepted) reason = prompt(AL('Reason for declining (optional):', 'Причина за одбивање (незадолжително):')) || null;
    try {
      await GF.API.ack(taskId, accepted, reason);
      GF.toast(accepted ? '✓' : AL('Declined', 'Одбиено'), 'success');
      GF.WWF._myday.acks = null;
      if (GF.WWF._apv) GF.WWF._apv.data = null;   // Approvals re-fetches
      GF.render.all();
    } catch (e) { GF.toast(AL('Failed: ', 'Неуспешно: ') + e.message, 'error'); }
  };

  GF.WWF._registerFullPageView({
    key: 'myday', icon: 'sun',
    label: () => AL('My Day', 'Мојот ден'),
    insertBefore: 'mywork',   // Operations rail group, beside My Week
    badge: () => Array.isArray(GF.WWF._myday.acks) && GF.WWF._myday.acks.length > 0,
  });
})();
