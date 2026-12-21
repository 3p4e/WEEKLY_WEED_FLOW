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
  GF.WWF.weekPanel = (extra) => {
    const st = GF.WWF._myday;
    if (GF.API.token && Date.now() - st.weekAt > 60000) loadWeek();
    return weekBlock(st.week, extra || '');
  };
  // the workbooks write labels as "Macedonian | English"
  const bi = (x) => { const p = String(x || '').split(' | '); return p.length === 2 ? (GF.state.lang === 'mk' ? p[0] : p[1]) : String(x || ''); };
  // "Prepared (QC Manager)" → "QC Manager": the step already says what is done, the line says by whom
  const who = (label) => { const t = bi(label), m = /\(([^()]+)\)\s*$/.exec(t); return m ? m[1] : t; };
  const dm = (iso) => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : '';
  // extra: tiles the calling screen adds (My Day: acknowledgements waiting)
  const weekBlock = (w, extra) => {
    if (!w) return extra ? `<div class="gf-tiles" id="md-tiles">${extra}</div>` : '';
    // What needs the person, as tiles (design: docs/DESIGN-SYSTEMS-2026-12.md): each tile names
    // the count, what it is, and its own action. A tile with nothing in it is not shown.
    const tile = (view, n, tone, en, mk, sub, goEn, goMk) => n ? `<button type="button" class="gf-tile${tone ? ' gf-tile--' + tone : ''}" data-mw="${view}"
        onclick="GF.setView('${view}')"><span class="n">${n}</span><span class="t">${AL(en, mk)}</span>${sub ? `<span class="s">${sub}</span>` : ''}
        <span class="go">${AL(goEn, goMk)} →</span></button>` : '';
    const sig = (w.signatures || []).length;
    const chips = [
      tile('mywork', w.tasks.overdue, 'bad', 'Tasks past their date', 'Задачи со поминат рок',
        w.tasks.blocked ? `${w.tasks.blocked} ${AL('blocked', 'блокирани')}` : '', 'Open them', 'Отвори ги'),
      !w.tasks.overdue ? tile('mywork', w.tasks.blocked, 'bad', 'Blocked tasks', 'Блокирани задачи', '', 'Open them', 'Отвори ги') : '',
      tile('signoffs', sig, 'warn', sig === 1 ? 'Report awaiting your signature' : 'Reports awaiting your signature',
        sig === 1 ? 'Извештај чека ваш потпис' : 'Извештаи чекаат ваш потпис', '', 'Review and sign', 'Прегледај и потпиши'),
      tile('mywork', w.tasks.due_today, '', 'Due today', 'Рок денес', '', 'See today', 'Види денес'),
    ].join('') + (extra || '');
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
      // "This week so far": the share of the report's steps that are done, as a
      // segmented bar each design system draws its own way (gf/anatomy.css .ds-seg).
      const doneN = list.filter(x => x.done).length;
      const pct = Math.round(100 * doneN / list.length);
      const bar = `<div class="gf-progress" id="md-progress"><span class="l">${AL('This week so far', 'Оваа недела досега')}</span>
          <div class="ds-seg" data-n="${Math.round(20 * doneN / list.length)}"></div><span class="p">${pct}%</span></div>`;
      steps = bar + `<ol class="gf-steps">${list.map((x, i) => `
          <li class="gf-step" data-done="${x.done ? 1 : 0}" data-next="${x.next && !x.done ? 1 : 0}"><span class="dot" aria-hidden="true">${x.done ? '✓' : i + 1}</span>
            <span><span class="t">${x.t}</span><br><span class="s">${x.next && !x.done ? AL('Your turn', 'Ваш ред') + (x.sub ? ' · ' + x.sub : '') : (x.sub || '')}</span></span>
          </li>`).join('')}</ol>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${action}</div>`;
      // Friday 14:00 has passed without a submitted report: this week's, or last week's still open
      if (r.late) steps = `<div id="mw-late" style="margin-top:8px;color:var(--red);font-weight:600;font-size:12.5px">⚠ ${AL('This week\'s report is late — it was due on Friday by 14:00', 'Извештајот за оваа недела доцни — рокот беше петок до 14:00')}</div>` + steps;
      else if (r.last_week) steps = `<div id="mw-late" style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:var(--red);font-weight:600;font-size:12.5px">⚠ ${AL(`Last week's report (${r.last_week.period}) was not submitted`, `Извештајот од минатата недела (${r.last_week.period}) не е поднесен`)}
          <button class="btn btn-sm" data-mw-act="lastweek" onclick="GF.setView('report')">${AL('Open the report', 'Отвори го извештајот')}</button></div>` + steps;
    }
    if (!chips && !steps && !exec) return '';
    if (!steps && !exec) return `<div class="gf-tiles" id="md-tiles">${chips}</div>`;
    return `${chips ? `<div class="gf-tiles" id="md-tiles">${chips}</div>` : ''}<div class="panel" id="md-week" style="margin-bottom:12px">
        <div class="panel-head"><span class="ttl">${AL('This week', 'Оваа недела')}</span>
          <span class="cnt" title="${AL('The report is due on Friday by 14:00', 'Извештајот се поднесува во петок до 14:00')}">${AL('report due', 'извештај до')} ${dm(w.deadline)} 14:00</span></div>
        <div class="panel-body" style="padding:8px 14px 12px">
          ${steps}${exec}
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
      <div class="panel" id="md-acks" style="margin-bottom:12px">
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
    // "Do this next" (Greenhouse, the floor layout): the first open task of today, with one big
    // button. Every system receives it; anatomy.css shows it only where the layout calls for it.
    // Ranking (review 2026-12-20): a task past its date comes first, oldest first, from any week, then
    // today's open tasks by priority. Only today's tasks used to count, so the most urgent work never showed.
    const todayIso = GF.facilityToday();
    const late = (GF.state.tasks || []).filter(t => !t.archived && t.status !== 'done' && t.due && t.due < todayIso
      && (t.owner === meId() || (t.helpers || []).includes(meId()))).sort((a, b) => a.due < b.due ? -1 : a.due > b.due ? 1 : 0);
    const queue = late.concat(open.filter(t => late.indexOf(t) < 0));
    const nx = queue[0];
    // a task finished on another screen (attributes.step, set in the task form) opens that screen first
    const STEP_LBL = { registers: AL('Open the registers', 'Отвори ги регистрите'), signoffs: AL('Go to sign-off', 'Оди на потпишување'),
      report: AL('Open the report', 'Отвори го извештајот') };
    const nxStep = nx && nx.attrs && STEP_LBL[nx.attrs.step] ? nx.attrs.step : '';
    const next = nx ? `
      <div class="md-next" id="md-next">
        <div class="md-next__k">${AL('Do this next', 'Направи го ова следно')}${nx.due && nx.due < todayIso ? ` · <span class="md-next__late">${AL('past its date', 'поминат рок')}</span>` : ''}</div>
        <div class="md-next__t">${GF.esc(nx.title)}</div>
        <div class="md-next__m">${GF.esc(GF.depAbbr(nx.dept))}${nx.due ? ' · ' + AL('due', 'рок') + ' ' + GF.esc(nx.due) : ''}${queue.length > 1 ? ' · ' + (queue.length - 1) + ' ' + AL('more after this', 'уште потоа') : ''}</div>
        ${nxStep ? `<button type="button" class="btn btn-primary md-next__go" data-step="${nxStep}" onclick="GF.setView('${nxStep}')">${GF.esc(STEP_LBL[nxStep])} →</button>
        <button type="button" class="btn btn-sm md-next__alt" onclick="GF.WWF.mdDone('${nx.id}')">${AL('Mark done', 'Означи завршено')}</button>`
        : `<button type="button" class="btn btn-primary md-next__go" onclick="GF.WWF.mdDone('${nx.id}')">${GF.icon('check', 'icon', 'currentColor')}<span>${AL('Mark done', 'Означи завршено')}</span></button>`}
      </div>` : '';
    // Mass Weed ("the bridge") Home is a panel grid: besides today and the week, a registers panel
    // (from /me/week, already loaded) and the floor figures (the facility totals the Floor screen
    // reads; loaded once, and only in this layout and for a role that can open the Floor).
    let panels = '';
    if (GF.state.layout === 'bridge') {   // set by layouts.js (GF.resolveLayout)
      const w = st.week, r = w && w.report;
      const reg = r ? `<div class="panel md-pan" id="md-registers">
          <div class="panel-head"><span class="ttl">${AL('Registers', 'Регистри')}</span><span class="cnt">${GF.esc(dm(w.deadline))}</span></div>
          <div class="panel-body md-pan__b">
            <div class="md-pan__fig"><span class="v">${r.rows || 0}</span><span class="l">${AL('rows this week', 'редови оваа недела')}</span></div>
            <div class="md-pan__fig"><span class="v">${r.status === 'locked' ? '✓' : r.status === 'draft' ? AL('Draft', 'Нацрт') : '—'}</span><span class="l">${AL('report', 'извештај')}</span></div>
            <button class="btn btn-sm" onclick="GF.setView('registers')">${AL('Open the registers', 'Отвори ги регистрите')} →</button>
          </div></div>` : '';
      const facMod = GF.moduleForKey && GF.moduleForKey('facility');
      const role = (GF.API.user || {}).role || 'USER';
      let floor = '';
      if (facMod && GF.moduleAccessibleFor && GF.moduleAccessibleFor(facMod, role) && GF.WWF._fac && GF.WWF.loadFacility) {
        const fs = GF.WWF._fac;
        if (!fs.data && !fs.loading && !fs.error && GF.API.token) GF.WWF.loadFacility().then(() => { if (GF.state.view === 'myday') GF.render.all(); });
        const t = (fs.data || {}).totals, rooms = ((fs.data || {}).rooms || []).filter(x => x.is_active !== false).length;
        const fig = (v, en, mk) => `<div class="md-pan__fig"><span class="v">${GF.esc(v)}</span><span class="l">${AL(en, mk)}</span></div>`;
        floor = `<div class="panel md-pan" id="md-floor">
          <div class="panel-head"><span class="ttl">${AL('Floor', 'Под')}</span></div>
          <div class="panel-body md-pan__b">${t
            ? fig(t.total || 0, 'plants', 'растенија') + fig(rooms, 'rooms', 'соби') + fig(t.flower || 0, 'in flower', 'во цветање')
            : `<div class="mw-skel" style="height:44px;flex:1"></div>`}
            <button class="btn btn-sm" onclick="GF.setView('facility')">${AL('Open the floor', 'Отвори го подот')} →</button>
          </div></div>`;
      }
      if (reg || floor) panels = `<div class="md-panels">${reg}${floor}</div>`;
    }
    // .md-grid / .md-margin: the systems lay Home out differently (docs/DESIGN-SYSTEMS-2026-12.md,
    // "Page layouts"): Almanac puts the week in a margin, Mass Weed in a panel beside today.
    return `<div class="md-grid">` + hero + next + strip + `<div class="md-margin">
      ${GF.WWF.weekPanel(acks.length ? `<button type="button" class="gf-tile gf-tile--warn" data-mw="acks"
          onclick="document.getElementById('md-acks').scrollIntoView({behavior:'smooth'})"><span class="n">${acks.length}</span>
          <span class="t">${AL('Waiting for your acknowledgement', 'Чекаат ваша потврда')}</span><span class="go">${AL('Accept or decline', 'Прифати или одбиј')} →</span></button>` : '')}
      </div>
      ${ackBlock}
      <div class="panel md-today">
        <div class="panel-head"><span class="ttl">${AL('Today', 'Денес')} · ${GF.dayLabel(GF.todayDay)}</span><span class="cnt">${open.length}</span></div>
        <div class="panel-body" style="padding:6px 14px 12px">
          ${open.map(row).join('') || `<div class="fr-empty" style="padding:6px 0">${AL('Nothing scheduled for today.', 'Ништо закажано за денес.')}</div>`}
          ${done.length ? `<div class="nav-group" style="padding:12px 0 4px">${AL('Completed earlier', 'Завршено претходно')}</div>${done.map(row).join('')}` : ''}
        </div>
      </div>${panels}</div>`;
  };

  // Mark done with an undo (review 2026-12-20): one tap with a glove must not finish a task for good.
  // Undo puts the previous status back through the same audited status path.
  GF.WWF.mdDone = (id) => {
    const t = GF.task && GF.task(id); if (!t) return;
    const prev = t.status;
    GF.setStatus(id, 'done');
    GF.render.all();
    const c = document.getElementById('toasts'); if (!c) return;
    const el = document.createElement('div');
    el.className = 'toast success md-undo'; el.setAttribute('role', 'status');
    el.innerHTML = `<span>${AL('Marked done', 'Означено завршено')}: ${GF.esc(t.title)}</span>
      <button type="button" class="btn btn-sm">${AL('Undo', 'Врати')}</button>`;
    // 8 seconds of the person's attention: the countdown pauses while a dialog is open (completing a task
    // opens the outcome note a moment later, and the Undo used to expire behind it).
    let left = 8;
    const tick = setInterval(() => { if (!document.querySelector('.overlay.open')) left -= 1; if (left <= 0) gone(); }, 1000);
    const gone = () => { clearInterval(tick); el.remove(); };
    el.querySelector('button').onclick = () => { GF.setStatus(id, prev); GF.render.all(); gone(); };
    c.appendChild(el);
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
