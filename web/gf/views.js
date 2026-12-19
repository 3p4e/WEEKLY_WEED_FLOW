/* views.js — Board, Timeline, Coordination, Dashboard, Team views. Global: GF.views */
window.GF = window.GF || {};

GF.viewHead = (titleKey, subKey, right = '') => `
  <div class="view-head">
    <div><div class="view-title">${GF.t(titleKey)}</div>
      <div class="view-sub">${GF.t(subKey)}</div></div>
    <div class="spacer"></div>${right}
  </div>`;

GF.views = {
  /* ── Board: horizontal day swimlanes ───────────────────────
     One full-width lane per weekday (Mon→Fri); inside each lane the day's
     tasks flow chronologically (by due date, then insertion order) into a
     responsive grid — NOT grouped by completion state. Tasks not pinned to a
     weekday collapse into an "Anytime" lane. A small status chip on each card
     still surfaces progress at a glance without organising the board by it. */
  board() {
    const tasks = GF.scopedTasks(GF.state.selWeek);
    const days = GF.DAYS.slice(0, 5);                       // Mon–Fri
    // Chronological within a lane: earliest due first, undated keep their
    // natural (creation) order via a stable sort.
    const due = t => (t.due ? Date.parse(t.due) : Infinity);
    const chrono = (a, b) => due(a) - due(b);
    const dayColor = { Mon:'var(--green)', Tue:'var(--blue)', Wed:'var(--orange)', Thu:'var(--violet)', Fri:'var(--teal)' };

    const lanes = days.map(day => ({
      label: GF.dayLabel(day),
      color: dayColor[day] || 'var(--primary)',
      today: day === GF.todayDay,
      items: tasks.filter(t => (t.days || []).includes(day)).slice().sort(chrono),
    }));
    const anytime = tasks.filter(t => !(t.days || []).some(d => days.includes(d))).slice().sort(chrono);
    if (anytime.length) lanes.push({ label: AL('Anytime', 'Во секое време'), color: 'var(--ink-3)', today: false, items: anytime });

    const card = t => {
      const d = GF.dep(t.dept);
      // Archived cards get the same muted + "Archived" chip treatment as
      // My Week, so a filtered-in archived row is never mistaken for live work.
      return `<div class="kcard" style="--dept-acc:${d.color}${t.archived ? ';opacity:.55' : ''}" onclick="GF.state.expanded.add('${t.id}');GF.setView('mywork')">
        <div class="kcard-top">
          <span class="kcard-dept" style="color:${d.color}" title="${GF.esc(GF.depName(t.dept))}">${GF.esc(GF.depAbbr(t.dept))}</span>
          ${t.archived ? `<span class="type-chip" title="${GF.t('archived')}">${GF.t('archived')}</span>` : ''}
          <span class="kstatus pill s-${t.status}" title="${GF.esc(GF.statusLabel(t.status))}"><span class="dot" style="background:currentColor;opacity:.75"></span>${GF.statusLabel(t.status)}</span>
        </div>
        <div class="kcard-title" title="${GF.esc(t.title)}">${GF.esc(t.title)}</div>
        <div class="kcard-foot">
          ${GF.avatars([t.owner, ...(t.helpers||[])], 22)}
          <div class="spacer"></div>
          <span class="prtag ${t.pr}">${GF.prLabel(t.pr)}</span>
        </div></div>`;
    };

    const body = lanes.map(l => `
      <div class="kcol${l.items.length ? '' : ' empty'}${l.today ? ' today' : ''}">
        <div class="kcol-head"><span class="dot" style="background:${l.color}"></span>${l.label}
          <span class="kcount">${l.items.length}</span></div>
        <div class="kcol-body">
          ${l.items.map(card).join('') || `<div class="kempty">—</div>`}
        </div></div>`).join('');

    const addBtn = GF.can('create')
      ? `<button class="btn btn-orange btn-sm" onclick="GF.openAdd(${GF.state.selWeek})">${GF.icon('plus','icon','currentColor')}${GF.t('new_task_btn')}</button>` : '';
    return GF.viewHead('board','board_sub', addBtn)
      + `<div class="kboard">${body}</div>`;
  },

  /* ── Timeline: day columns across the week ─────────────── */
  timeline() {
    const tasks = GF.scopedTasks(GF.state.selWeek);
    const days = GF.DAYS.slice(0, 5);
    const cols = days.map(day => {
      const items = tasks.filter(t => (t.days||[]).includes(day));
      const isToday = day === GF.todayDay;
      return `<div class="tlcol ${isToday?'today':''}">
        <div class="tlcol-head">${GF.dayLabel(day)}<span class="kcount">${items.length}</span></div>
        <div class="tlcol-body">
          ${items.map(t => { const d = GF.dep(t.dept);
            return `<div class="tlcard s-${t.status}" style="border-left-color:${d.color}"
              onclick="GF.state.expanded.add('${t.id}');GF.setView('mywork')">
              <div class="tlcard-title">${GF.esc(t.title)}</div>
              <div class="tlcard-meta"><span class="pill s-${t.status}" style="pointer-events:none"><span class="dot" style="background:currentColor;opacity:.7"></span>${GF.statusLabel(t.status)}</span>${GF.avatars([t.owner],20)}</div>
            </div>`; }).join('') || `<div class="kempty">—</div>`}
        </div></div>`;
    }).join('');
    return GF.viewHead('timeline','timeline_sub') + `<div class="timeline-grid">${cols}</div>`;
  },

  /* ── Coordination: cross-department handoffs ───────────── */
  coord() {
    const tasks = GF.scopedTasks(GF.state.selWeek);
    const rows = tasks.filter(t => GF.HANDOFF[t.dept]).map(t => {
      const from = GF.dep(t.dept), toId = GF.HANDOFF[t.dept], to = GF.dep(toId);
      const ready = t.status === 'done';
      return `<div class="coord-row ${ready?'ready':''}">
        <div class="coord-task">
          <div class="coord-title">${GF.esc(t.title)}</div>
          <div class="coord-id">${GF.esc(t.id)}</div>
        </div>
        <div class="coord-flow">
          <span class="hbadge" title="${GF.esc(GF.depName(t.dept))}"><span class="chip-dept">${GF.icon(from.icon,'icon',from.color)}</span>${GF.esc(GF.depAbbr(t.dept))}</span>
          ${GF.icon('arrowR','icon','var(--ink-3)')}
          <span class="hbadge" title="${GF.esc(GF.depName(toId))}"><span class="chip-dept">${GF.icon(to.icon,'icon',to.color)}</span>${GF.esc(GF.depAbbr(toId))}</span>
        </div>
        <div class="coord-status">
          ${ready ? `<span class="coord-tag ok">${GF.icon('check','icon','#fff')}${AL('Ready','Подготвено')}</span>`
            : `<span class="coord-tag prog">${GF.icon('clock','icon')}${GF.statusLabel(t.status)}</span>`}
        </div>
      </div>`;
    }).join('');
    return GF.viewHead('coordination','coord_sub')
      + `<div class="coord-list">${rows || `<div class="kempty" style="padding:40px;text-align:center">—</div>`}</div>`;
  },

  /* ── Dashboard: production overview ────────────────────── */
  dash() {
    // Aggregate-only view: archived rows ("Show archived" on) are history —
    // keep them out of every KPI / breakdown / workload number here.
    const all = GF.scopedTasks(GF.state.selWeek).filter(t => !t.archived);
    const n = all.length;
    const by = s => all.filter(t => t.status === s).length;
    const rate = n ? Math.round(by('done')/n*100) : 0;

    // ── KPI week-over-week deltas: the SAME sidebar-scoped aggregate one week
    // earlier (GF.scopedTasks honours the active dept/tag/search filter, so the
    // comparison is like-for-like). REAL task data only — with no prior week
    // loaded (selWeek 0, or a genuinely empty previous week) every KPI renders
    // WITHOUT a delta rather than inventing one.
    const prevWeek = GF.state.selWeek - 1;
    const prev = prevWeek >= 0 ? GF.scopedTasks(prevWeek).filter(t => !t.archived) : [];
    const havePrev = prev.length > 0;
    const pn = prev.length;
    const pBy = s => prev.filter(t => t.status === s).length;
    const pRate = pn ? Math.round(pBy('done')/pn*100) : 0;
    // `dir` = which direction reads as good (green); omit for a neutral,
    // purely-informational change (grey).
    const wow = (cur, was, unit, dir) => {
      if (!havePrev) return '';
      const d = cur - was, mag = Math.abs(d);
      const arrow = d > 0 ? '▲' : d < 0 ? '▼' : '±';
      const tone = d === 0 ? 'flat' : !dir ? 'flat' : ((dir === 'up') === (d > 0)) ? 'good' : 'bad';
      return `<div class="kpi-delta kpi-delta--${tone}" title="${AL('vs last week','сп. со минатата недела')}">${arrow} ${mag}${unit || ''}</div>`;
    };

    const statRows = GF.STATUS_ORDER.map(s => {
      const c = by(s), pct = n ? Math.round(c/n*100) : 0;
      const col = { pending:'var(--ink-3)', working:'var(--orange)', review:'var(--blue)', stuck:'var(--red)', postponed:'var(--amber)', done:'var(--green)' }[s];
      return `<div class="dash-bar-row"><span class="dbl">${GF.statusLabel(s)}</span>
        <div class="track" style="flex:1"><span style="width:${pct}%;background:${col}"></span></div>
        <span class="dbv">${c}</span></div>`;
    }).join('');
    // by department
    const deptCounts = {}; all.forEach(t => deptCounts[t.dept] = (deptCounts[t.dept]||0)+1);
    const deptRows = GF.DEPTS.filter(d => deptCounts[d.id]).sort((a,b)=>deptCounts[b.id]-deptCounts[a.id]).map(d => {
      const c = deptCounts[d.id], pct = Math.round(c/n*100);
      return `<div class="dash-bar-row"><span class="dbl" style="color:${d.color};font-weight:700">${GF.esc(GF.depName(d.id))}</span>
        <div class="track" style="flex:1"><span style="width:${pct}%;background:${d.color}"></span></div>
        <span class="dbv">${c}</span></div>`;
    }).join('');
    // workload by person
    const load = {}; all.forEach(t => { [t.owner,...(t.helpers||[])].forEach(p => load[p]=(load[p]||0)+1); });
    const loadRows = Object.entries(load).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([id,c]) => {
      const p = GF.PEOPLE[id]; if(!p) return '';
      return `<div class="dash-person">${GF.avatar(id,30)}<div style="flex:1;min-width:0">
        <div class="dp-name">${GF.esc(p.name)}</div><div class="dp-role">${GF.esc(GF.roleLabel(p.role))}</div></div>
        <span class="dp-count">${c}</span></div>`;
    }).join('');
    const dayCount = {}; GF.DAYS.forEach(d => dayCount[d]=all.filter(t=>(t.days||[]).includes(d)).length);
    const busiest = Object.entries(dayCount).sort((a,b)=>b[1]-a[1])[0];
    const blockers = all.filter(t=>t.status==='stuck');

    // ── Alerts feed: the user's REAL notifications (GF.WWF._notif.items — the
    // very array the Inbox renders), surfaced here with ages. The notifications
    // module owns loading/polling; kick a load if it hasn't run yet this
    // session (self-guarded, re-renders when it lands), exactly as
    // GF.views.inbox does. No new data, no invented fields.
    const notif = (GF.WWF && GF.WWF._notif) || null;
    if (notif && GF.API && GF.API.token && GF.WWF.loadInbox && (!notif.loaded || notif.user !== GF.state.user)) GF.WWF.loadInbox();
    const ago = (iso) => {
      const ms = Date.now() - Date.parse(iso);
      if (!isFinite(ms) || ms < 0) return '';
      const m = Math.floor(ms/60000);
      if (m < 1) return AL('now','сега');
      if (m < 60) return m + 'm';
      const h = Math.floor(m/60);
      if (h < 24) return h + 'h';
      return Math.floor(h/24) + 'd';
    };
    // Compact one-line label from the backend's structured params only — the
    // module's full sentence() renderer is a private closure we cannot call, so
    // this is the short form the feed needs, built from the same real fields
    // (verb + params + actor); never invents a field.
    const alertText = (a) => {
      const p = a.params || {}, t = p.title || '';
      const who = (GF.PEOPLE[a.actor_id] && GF.PEOPLE[a.actor_id].name) || AL('Someone','Некој');
      const stl = (v) => GF.statusLabel(({pending:'pending',ongoing:'working',completed:'done'})[v] || v);
      switch (a.verb) {
        case 'overdue':        return AL(`Overdue: ${t}`, `Задоцнето: ${t}`);
        case 'due_soon':       return AL(`Due today: ${t}`, `Рок денес: ${t}`);
        case 'assigned':       return AL(`Assigned: ${t}`, `Доделено: ${t}`);
        case 'unassigned':     return AL(`Unassigned: ${t}`, `Отстрането: ${t}`);
        case 'commented':      return AL(`${who} commented: ${t}`, `${who} коментираше: ${t}`);
        case 'status_changed': return `${t} → ${stl(p.new)}`;
        case 'created':        return AL(`New: ${t}`, `Ново: ${t}`);
        case 'ack':            return p.accepted ? AL(`Accepted: ${t}`, `Прифатено: ${t}`) : AL(`Declined: ${t}`, `Одбиено: ${t}`);
        case 'report_locked':  return AL(`Weekly ${p.kind||''} locked`, `Заклучен неделен запис`) + (p.week_start ? ` (${p.week_start})` : '');
        // Batch events: `strain`/`room` per the cultivation.py contract, with
        // the older `cultivar` / no-room shape as fallback (R2-FE-04).
        case 'batch_added':    return `${p.code ? p.code + ' · ' : ''}${p.plant_count ?? '?'}× ${p.strain || p.cultivar || ''}${p.room || p.room_name ? ' → ' + (p.room || p.room_name) : ''}`;
        case 'clone_run_started': return `${p.cultivar||''} · ${p.planned_count||''} cuttings`;
        case 'batch_moved':    return `${p.code ? p.code + ' · ' : ''}${p.strain || p.cultivar || ''}: ${p.old_room || p.old_phase || '?'} → ${p.room || p.phase || '?'}`;
        case 'handoff':        return AL(`Handoff to ${p.to_dept||''}: ${t}`, `Префрлање до ${p.to_dept||''}: ${t}`);
        case 'handoff_resolved': return AL(`Handoff ${p.status||''}: ${t}`, `Префрлање ${({accepted:'прифатено',rejected:'одбиено',cancelled:'откажано'})[p.status] || p.status || ''}: ${t}`);
        case 'oos_opened':     return `${p.oos_number||''} · ${p.batch_id||''}`;
        case 'decon_swab_positive': return AL(`Positive swab ${p.swab_code||''} — ${p.room||''}`, `Позитивен брис ${p.swab_code||''} — ${p.room||''}`);
        // No backend code emits batch_closed; an unknown verb reads as words.
        default:               return t || String(a.verb || '').replace(/_/g, ' ');
      }
    };
    // Severity from real fields: overdue + the quality-automation stuck reasons
    // read critical; due-soon and a non-completing status change read warn.
    const alertTone = (a) => (a.verb === 'overdue' || a.reason === 'capa_stuck' || a.reason === 'validation_stuck') ? 'crit'
      : (a.verb === 'due_soon' || (a.verb === 'status_changed' && (a.params||{}).new !== 'completed')) ? 'warn' : '';
    const alerts = notif ? (notif.items || []).slice(0, 5) : [];
    const alertRows = alerts.map(a => {
      const tone = alertTone(a);
      return `<div class="dash-alert${tone ? ' dash-alert--' + tone : ''}"${a.task_id ? ` style="cursor:pointer" onclick="GF.WWF.openNotif&&GF.WWF.openNotif('${GF.esc(a.id)}','${GF.esc(a.task_id)}')"` : ''}>
        <span class="dash-alert-dot"></span>
        <span class="dash-alert-tx">${GF.esc(alertText(a))}</span>
        <span class="dash-alert-age">${GF.esc(ago(a.created_at))}</span></div>`;
    }).join('');
    const alertsCard = `<div class="dash-card dash-card--wide"><div class="dash-card-ttl">${AL('Alerts','Предупредувања')}${
        notif && notif.unread ? ' · ' + notif.unread : ''}</div>
      ${alertRows || `<div class="dash-alert-empty">${!notif || !notif.loaded
        ? AL('Loading notifications…','Вчитување известувања…')
        : AL('All clear — no alerts.','Сè е чисто — нема предупредувања.')}</div>`}</div>`;

    // ── Pipeline strip: every department as a compact lifecycle pill in
    // batch-flow order (GF.HANDOFF), computed from the FULL week's live tasks
    // (not the filtered aggregate above) so it stays a stable cross-department
    // health + navigation control — clicking a pill filters the dashboard to
    // that department, the same idiom as the sidebar department list. This is
    // the real-data realization of the mockup's "modules strip with lifecycle
    // pills"; the mockup's QMS validation lifecycle has no in-app data source
    // (deferred — see report).
    const weekLive = GF.weekTasks(GF.state.selWeek).filter(t => !t.archived);
    const STATE_LBL = { idle:AL('Idle','Мирува'), blocked:AL('Blocked','Блокирано'),
      done:AL('Done','Завршено'), active:AL('Active','Активно'), queued:AL('Queued','Во ред') };
    const STATE_COL = { idle:'var(--ink-3)', blocked:'var(--red)', done:'var(--green)', active:'var(--orange)', queued:'var(--blue)' };
    const deptState = (id) => {
      const dt = weekLive.filter(t => t.dept === id);
      if (!dt.length) return 'idle';
      if (dt.some(t => t.status === 'stuck')) return 'blocked';
      if (dt.every(t => t.status === 'done')) return 'done';
      if (dt.some(t => t.status === 'working' || t.status === 'review')) return 'active';
      return 'queued';
    };
    const H = GF.HANDOFF || {};
    const tos = new Set(Object.values(H));
    let cursor = Object.keys(H).find(f => !tos.has(f));
    const order = [], seen = new Set();
    while (cursor && !seen.has(cursor)) { order.push(cursor); seen.add(cursor); cursor = H[cursor]; }
    GF.DEPTS.forEach(d => { if (!seen.has(d.id)) { order.push(d.id); seen.add(d.id); } });
    const modPills = order.map(id => {
      const st = deptState(id), cnt = weekLive.filter(t => t.dept === id).length;
      const on = GF.state.deptFilter === id;
      return `<button class="dash-mod dash-mod--${st}${on ? ' on' : ''}" style="--mc:${STATE_COL[st]}"
        title="${GF.esc(GF.depName(id))} — ${STATE_LBL[st]}${cnt ? ' · ' + cnt : ''}" onclick="GF.filterDept('${id}')">
        <span class="dash-mod-dot"></span>${GF.esc(GF.depAbbr(id))}${cnt ? `<span class="dash-mod-n">${cnt}</span>` : ''}</button>`;
    }).join('');
    const modsStrip = `<div class="dash-strip">
      <span class="dash-strip-h">${AL('Pipeline','Тек')}</span>
      <div class="dash-mods">${modPills}</div></div>`;

    // ── Resource HUD: site-wide REAL totals, reusing the facility resource
    // strip idiom (.fac-resbar). Crew / departments / active-this-week /
    // open-handoffs are all in scope right now. Cultivar (strain) and batch
    // counts render ONLY when the Cultivation view has already loaded them into
    // GF.WWF._cult — forward-compatible, no dashboard-scope fetch. The mockup's
    // revenue tile is DEFERRED: no field or endpoint exists for it (see report).
    const activeIds = new Set();
    weekLive.forEach(t => [t.owner, ...(t.helpers||[])].forEach(p => activeIds.add(p)));
    const activeN = [...activeIds].filter(id => GF.PEOPLE[id]).length;
    const crewN = Object.keys(GF.PEOPLE).filter(id => !GF.PEOPLE[id].inactive).length;
    const pendingHandoffs = weekLive.filter(t => GF.HANDOFF[t.dept] && t.status !== 'done').length;
    const cult = (GF.WWF && GF.WWF._cult) || null;
    const res = (v, l, c, title) => `<div class="fac-res"${title ? ` title="${GF.esc(title)}"` : ''}><span class="fac-res-ic" style="color:${c}"></span><span class="fac-res-v" style="color:${c}">${v}</span><span class="fac-res-l">${GF.esc(l)}</span></div>`;
    const hud = `<div class="fac-resbar">
      ${res(crewN, AL('Crew','Екипаж'), 'var(--ink)', AL('Active roster','Активен состав'))}
      ${res(GF.DEPTS.length, AL('Departments','Оддели'), 'var(--teal)')}
      ${res(activeN, AL('Active this week','Активни оваа недела'), 'var(--green)')}
      ${res(pendingHandoffs, AL('Open handoffs','Отворени предавања'), 'var(--orange)')}
      ${cult && Array.isArray(cult.cultivars) ? res(cult.cultivars.length, AL('Strains','Сорти'), 'var(--violet)') : ''}
      ${cult && Array.isArray(cult.batches) ? res(cult.batches.length, AL('Batches','Серии'), 'var(--blue)') : ''}
    </div>`;

    const kpi = (v,l,c,delta) => `<div class="kpi"><div class="kpi-v" style="color:${c}">${v}</div><div class="kpi-l">${l}</div>${delta || ''}</div>`;
    return GF.viewHead('dashboard','dash_sub') + `
      <div class="dash-kpis">
        ${kpi(rate+'%', GF.t('completion'), 'var(--green)', wow(rate, pRate, 'pp', 'up'))}
        ${kpi(n, GF.t('total'), 'var(--ink)', wow(n, pn, ''))}
        ${kpi(by('working'), GF.t('working'), 'var(--orange)', wow(by('working'), pBy('working'), ''))}
        ${kpi(by('stuck'), GF.t('stuck'), 'var(--red)', wow(by('stuck'), pBy('stuck'), '', 'down'))}
        ${kpi(busiest?GF.dayLabel(busiest[0]):'—', GF.t('busiest'), 'var(--violet)')}
      </div>
      <div class="dash-grid">
        <div class="dash-card"><div class="dash-card-ttl">${GF.t('completion')} · ${GF.t('total')}</div>
          ${(() => { const ang = Math.round(rate * 1.8); return `
          <div class="mw-gauge" title="${GF.t('completion')}: ${rate}%">
            <div class="mw-gauge__arc" style="background:conic-gradient(from 270deg, var(--green) 0deg ${ang}deg, var(--surface-3) ${ang}deg 180deg, transparent 180deg 360deg)"></div>
            <div class="mw-gauge__needle" style="transform:translateX(-50%) rotate(${ang - 90}deg)"></div>
            <div class="mw-gauge__val">${rate}%</div>
          </div>`; })()}
          ${statRows}</div>
        <div class="dash-card"><div class="dash-card-ttl">${GF.t('departments')}</div>${deptRows||'<div class="kempty">—</div>'}</div>
        <div class="dash-card"><div class="dash-card-ttl">${GF.t('responsible')}</div>${loadRows||'<div class="kempty">—</div>'}</div>
        <div class="dash-card"><div class="dash-card-ttl">${GF.t('blocker')} · ${blockers.length}</div>
          ${blockers.map(t=>`<div class="dash-blk">${GF.icon('flag','icon','var(--red)')}<div><div class="dbk-t">${GF.esc(t.title)}</div><div class="dbk-s">${GF.esc(t.blocker||'')}</div></div></div>`).join('')||`<div class="kempty">${AL('None 🎉', 'Нема 🎉')}</div>`}</div>
        ${alertsCard}
      </div>
      ${modsStrip}
      ${hud}`;
  },

  /* ── Executive Overview: exec-only, cross-department, one screen ──────
     Owner / CEO / COO only. Managers keep every task capability; executives
     additionally get this read: north-star KPIs (10-second rule), a department
     matrix they can toggle visibility on, the batch-flow / dependency pipeline
     (where the baton is and where it's stuck), a "needs attention" risk zone,
     and an on-demand AI brief. Everything respects the exec's hidden-department
     choices and the selected week. */
  exec() {
    const todayStr = GF.localDateStr(new Date());
    // Exec KPIs / matrix / pipeline / attention are live-work aggregates —
    // archived tasks (visible only with "Show archived" on) stay out.
    // NOTE: this is deliberately NOT `GF.execTasks(GF.state.selWeek)` (core.js)
    // even though the two look interchangeable (both are "weekTasks filtered
    // to the visible departments"). GF.execTasks omits the `!t.archived` step
    // — its own test (task-filters.test.js) pins that it "ignores the sidebar
    // filters and honours only the hidden-department set", archived included.
    // Calling it here would let an archived task leak back into this screen's
    // KPI totals and risk/blocked lists the moment "Show archived" is off,
    // which is exactly the leak this filter exists to prevent. Keep both.
    const allWeek = GF.weekTasks(GF.state.selWeek).filter(t => !t.archived);  // every department
    const shown = allWeek.filter(t => GF.execDeptShown(t.dept)); // visible only → KPIs
    const isDone = t => t.status === 'done';
    const n = shown.length;
    const by = s => shown.filter(t => t.status === s).length;
    const done = by('done'), rate = n ? Math.round(done / n * 100) : 0;
    const blocked = shown.filter(t => t.status === 'stuck');
    const atRisk = shown.filter(t => t.due && t.due < todayStr && !isDone(t));
    const people = new Set(); shown.forEach(t => { people.add(t.owner); (t.helpers || []).forEach(h => people.add(h)); });
    const activeCount = [...people].filter(id => GF.PEOPLE[id]).length;

    // North-star KPI tiles
    const kpi = (v, l, c, sub) => `<div class="ekpi"><div class="ekpi-v" style="color:${c}">${v}</div>
      <div class="ekpi-l">${l}</div>${sub != null ? `<div class="ekpi-sub">${sub}</div>` : ''}</div>`;
    const kpis = `<div class="exec-kpis">
      ${kpi(rate + '%', AL('Completion', 'Завршеност'), 'var(--green)', done + '/' + n)}
      ${kpi(by('working'), AL('In progress', 'Во тек'), 'var(--orange)', '')}
      ${kpi(by('review'), AL('In review', 'На преглед'), 'var(--blue)', '')}
      ${kpi(blocked.length, AL('Blocked', 'Блокирани'), 'var(--red)', '')}
      ${kpi(atRisk.length, AL('Overdue', 'Задоцнети'), 'var(--amber)', '')}
      ${kpi(activeCount, AL('Active people', 'Активни лица'), 'var(--violet)', '')}
    </div>`;

    // Department matrix with a per-department visibility toggle
    const seg = (c, col) => c ? `<span style="flex:${c};background:${col}"></span>` : '';
    const deptRow = d => {
      const dt = allWeek.filter(t => t.dept === d.id);
      const on = GF.execDeptShown(d.id);
      const dn = dt.length, dd = dt.filter(isDone).length;
      const dw = dt.filter(t => t.status === 'working').length, ds = dt.filter(t => t.status === 'stuck').length;
      const drate = dn ? Math.round(dd / dn * 100) : 0;
      return `<div class="exec-drow ${on ? '' : 'off'}">
        <button class="exec-eye" onclick="GF.toggleExecDept('${d.id}')"
          title="${on ? AL('Hide from overview', 'Сокриј од прегледот') : AL('Show in overview', 'Прикажи во прегледот')}">${GF.icon(on ? 'eye' : 'eyeOff')}</button>
        <span class="exec-dname"><span class="dept-dot" style="background:${d.color}"></span>${GF.esc(GF.depName(d.id))}</span>
        <div class="exec-dbar" title="${dd} ${AL('done', 'завршени')} · ${dw} ${AL('in progress', 'во тек')} · ${ds} ${AL('blocked', 'блокирани')}">
          ${dn ? seg(dd, 'var(--green)') + seg(dw, 'var(--orange)') + seg(ds, 'var(--red)') + seg(dn - dd - dw - ds, 'var(--surface-3)')
               : `<span style="flex:1;background:var(--surface-3)"></span>`}
        </div>
        <span class="exec-dstat">${dn ? drate + '%' : '—'}</span>
        <span class="exec-dcount">${dn}</span>
      </div>`;
    };
    const hiddenN = GF.state.execHidden.size;
    const matrix = `<div class="dash-card exec-card">
      <div class="exec-card-ttl">${GF.icon('layers', 'icon', 'var(--ink-3)')}${AL('Departments', 'Оддели')}
        ${hiddenN ? `<button class="exec-reset" onclick="GF.resetExecDepts()">${AL('Show all', 'Прикажи ги сите')} · ${hiddenN} ${AL('hidden', 'скриени')}</button>` : ''}
      </div>
      ${GF.DEPTS.map(deptRow).join('')}</div>`;

    // Dependency / batch-flow pipeline (ordered from GF.HANDOFF)
    const H = GF.HANDOFF || {};
    const tos = new Set(Object.values(H));
    let cur = Object.keys(H).find(f => !tos.has(f));
    const order = []; const seen = new Set();
    while (cur && !seen.has(cur)) { order.push(cur); seen.add(cur); cur = H[cur]; }
    const node = id => {
      const d = GF.dep(id), dt = shown.filter(t => t.dept === id);
      const ready = dt.filter(isDone).length;
      const wip = dt.filter(t => t.status === 'working' || t.status === 'review').length;
      const stuck = dt.filter(t => t.status === 'stuck').length;
      const cls = stuck ? 'bottleneck' : (ready && !wip && !stuck && dt.length ? 'ready' : '');
      const tag = stuck ? `<span class="pipe-tag stuck">${AL('bottleneck', 'тесно грло')}</span>`
        : (cls === 'ready' ? `<span class="pipe-tag ready">${AL('ready', 'готово')}</span>` : '');
      return `<div class="pipe-node ${cls}" title="${GF.esc(GF.depName(id))} — ${ready} ${AL('ready', 'готови')} · ${wip} ${AL('in progress', 'во тек')}${stuck ? ' · ' + stuck + ' ' + AL('blocked', 'блокирани') : ''}">
        <span class="pipe-dept" style="color:${d.color}">${GF.icon(d.icon, 'icon', d.color)}${GF.esc(GF.depAbbr(id))}</span>
        <div class="pipe-counts"><span class="pc done">${ready}</span><span class="pc wip">${wip}</span>${stuck ? `<span class="pc stuck">${stuck}</span>` : ''}</div>
        ${tag}</div>`;
    };
    const pipeInner = order.length
      ? order.map((id, i) => node(id) + (i < order.length - 1 ? `<span class="pipe-arrow">${GF.icon('arrowR', 'icon', 'var(--ink-3)')}</span>` : '')).join('')
      : `<div class="kempty">—</div>`;
    const pipeline = `<div class="dash-card exec-card">
      <div class="exec-card-ttl">${GF.icon('link', 'icon', 'var(--ink-3)')}${AL('Batch flow & dependencies', 'Тек на серии и зависности')}</div>
      <div class="exec-pipe">${pipeInner}</div>
      <div class="pipe-legend"><span><i class="pl done"></i>${AL('ready to hand off', 'готово за предавање')}</span>
        <span><i class="pl wip"></i>${AL('in progress', 'во тек')}</span><span><i class="pl stuck"></i>${AL('blocked', 'блокирани')}</span></div>
    </div>`;

    // Needs-attention risk zone
    const attn = [...blocked.map(t => ({ t, k: 'stuck' })),
                  ...atRisk.filter(t => t.status !== 'stuck').map(t => ({ t, k: 'overdue' }))].slice(0, 8);
    const attnRows = attn.map(({ t, k }) => {
      const d = GF.dep(t.dept);
      const tag = k === 'stuck' ? `<span class="attn-tag stuck">${AL('Blocked', 'Блокирано')}</span>`
        : `<span class="attn-tag overdue">${AL('Overdue', 'Задоцнето')}</span>`;
      const sub = t.blocker ? GF.esc(t.blocker) : (t.due ? `${AL('Due', 'Рок')} ${GF.esc(t.due)}` : '');
      return `<div class="attn-row" onclick="GF.state.expanded.add('${t.id}');GF.setView('mywork')">
        <span class="dept-dot" style="background:${d.color}"></span>
        <div class="attn-body"><div class="attn-title">${GF.esc(t.title)}</div>${sub ? `<div class="attn-sub">${sub}</div>` : ''}</div>
        ${tag}</div>`;
    }).join('');
    const risk = `<div class="dash-card exec-card">
      <div class="exec-card-ttl">${GF.icon('flag', 'icon', 'var(--red)')}${AL('Needs attention', 'Бара внимание')}
        <span class="exec-chip">${attn.length}</span></div>
      ${attnRows || `<div class="kempty" style="padding:22px 8px;text-align:center">${AL('All clear 🎉', 'Сè е чисто 🎉')}</div>`}</div>`;

    // ── Role-specific strips: every executive reads BOTH operations and
    // direction, so a CEO also sees Operations and a COO also sees Direction.
    const role = GF.curRole();
    const isExec = role === 'owner' || role === 'ceo' || role === 'coo' || role === 'admin';
    const showOps = isExec;
    const showStrategy = isExec;

    let opsStrip = '';
    if (showOps) {
      // On-time %: completed-this-week with a due date, done on/before it —
      // no-deadline completions are excluded (same rule as the backend report).
      const doneDue = shown.filter(t => isDone(t) && t.due);
      const onTime = doneDue.filter(t => !t.completed_date || t.completed_date <= t.due);
      const otPct = doneDue.length ? Math.round(onTime.length / doneDue.length * 100) + '%' : '—';
      const rowsHtml = GF.DEPTS.filter(d => GF.execDeptShown(d.id)).map(d => {
        const dt = allWeek.filter(t => t.dept === d.id);
        const stuckN = dt.filter(t => t.status === 'stuck').length;
        const overN = dt.filter(t => t.due && t.due < todayStr && !isDone(t)).length;
        if (!stuckN && !overN) return '';
        return `<div class="ops-row"><span class="dept-dot" style="background:${d.color}"></span>
          <span class="ops-name">${GF.esc(GF.depName(d.id))}</span>
          ${stuckN ? `<span class="ops-tag stuck">${stuckN} ${AL('blocked', 'блокирани')}</span>` : ''}
          ${overN ? `<span class="ops-tag overdue">${overN} ${AL('overdue', 'задоцнети')}</span>` : ''}</div>`;
      }).join('');
      opsStrip = `<div class="dash-card exec-card exec-strip">
        <div class="exec-card-ttl">${GF.icon('wrench', 'icon', 'var(--ink-3)')}${AL('Operations', 'Операции')}
          <span class="exec-chip">${AL('COO lens', 'COO поглед')}</span></div>
        <div class="strip-kpis">
          <div class="skpi"><span class="v" style="color:var(--green)">${otPct}</span><span class="l">${AL('On-time (with deadlines)', 'Навремено (со рокови)')}</span></div>
          <div class="skpi"><span class="v" style="color:var(--red)">${blocked.length}</span><span class="l">${AL('Bottlenecks', 'Тесни грла')}</span></div>
        </div>
        ${rowsHtml || `<div class="kempty" style="padding:10px 4px">${AL('No bottlenecks this week 🎉', 'Нема тесни грла оваа недела 🎉')}</div>`}
      </div>`;
    }

    let strategyStrip = '';
    if (showStrategy) {
      // 6-week completion trend from client data — all loaded weeks live in
      // GF.state.tasks, so no extra API round-trip is needed.
      const from = Math.max(0, GF.state.selWeek - 5);
      const pts = [];
      for (let i = from; i <= GF.state.selWeek; i++) {
        const wt = GF.weekTasks(i);
        pts.push({ i, label: 'W' + (GF.calendar.weeks[i] ? GF.calendar.weeks[i].weekNum : i),
                   rate: wt.length ? Math.round(wt.filter(isDone).length / wt.length * 100) : null,
                   total: wt.length });
      }
      const val = pts.filter(x => x.rate !== null);
      const W = 240, H = 52, PAD = 6;
      let spark = '';
      if (val.length >= 2) {
        const xs = (idx) => PAD + idx * ((W - 2 * PAD) / (pts.length - 1));
        const ys = (r) => H - PAD - (r / 100) * (H - 2 * PAD);
        const poly = pts.map((x, idx) => x.rate === null ? null : `${xs(idx).toFixed(1)},${ys(x.rate).toFixed(1)}`)
          .filter(Boolean).join(' ');
        const last = val[val.length - 1];
        const lastIdx = pts.indexOf(last);
        spark = `<svg viewBox="0 0 ${W} ${H}" class="spark" role="img">
          <polyline points="${poly}" fill="none" stroke="var(--green)" stroke-width="2" stroke-linejoin="round"/>
          ${pts.map((x, idx) => x.rate === null ? '' :
            `<circle cx="${xs(idx).toFixed(1)}" cy="${ys(x.rate).toFixed(1)}" r="${idx === lastIdx ? 3.5 : 2}"
              fill="var(--green)"><title>${GF.esc(x.label)}: ${x.rate}% (${x.total} ${AL('tasks', 'задачи')})</title></circle>`).join('')}
        </svg>`;
      }
      const cur = pts[pts.length - 1], prev = pts.length > 1 ? pts[pts.length - 2] : null;
      let delta = '';
      if (cur && prev && cur.rate !== null && prev.rate !== null) {
        const d = cur.rate - prev.rate;
        delta = `<span class="wow ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)} ${AL('pp WoW', 'пп сп. мин. нед.')}</span>`;
      }
      const exceptions = attn.slice(0, 5).map(({ t, k }) => {
        const d = GF.dep(t.dept);
        return `<div class="attn-row" onclick="GF.state.expanded.add('${t.id}');GF.setView('mywork')">
          <span class="dept-dot" style="background:${d.color}"></span>
          <div class="attn-body"><div class="attn-title">${GF.esc(t.title)}</div></div>
          <span class="attn-tag ${k === 'stuck' ? 'stuck' : 'overdue'}">${k === 'stuck' ? AL('Blocked', 'Блокирано') : AL('Overdue', 'Задоцнето')}</span></div>`;
      }).join('');
      strategyStrip = `<div class="dash-card exec-card exec-strip">
        <div class="exec-card-ttl">${GF.icon('trend', 'icon', 'var(--ink-3)')}${AL('Direction', 'Насока')}
          <span class="exec-chip">${AL('CEO lens', 'CEO поглед')}</span></div>
        <div class="strip-kpis">
          <div class="skpi"><span class="v" style="color:var(--green)">${cur && cur.rate !== null ? cur.rate + '%' : '—'}</span>
            <span class="l">${AL('Completion this week', 'Завршеност оваа недела')} ${delta}</span></div>
          <div class="spark-wrap">${spark || `<span class="kempty">${AL('Not enough weeks yet', 'Сè уште нема доволно недели')}</span>`}
            <div class="spark-lbl">${AL('6-week completion trend', 'Тренд на завршеност — 6 недели')}</div></div>
        </div>
        ${exceptions ? `<div class="strip-sub">${AL('Exceptions only', 'Само исклучоци')}</div>${exceptions}`
                     : `<div class="kempty" style="padding:10px 4px">${AL('No exceptions 🎉', 'Нема исклучоци 🎉')}</div>`}
      </div>`;
    }

    const strips = (opsStrip || strategyStrip)
      ? `<div class="exec-strips">${opsStrip}${strategyStrip}</div>` : '';

    const briefBtn = `<button class="btn btn-sm" onclick="GF.execBrief()">${GF.icon('sparkle', 'icon')}${AL('AI brief', 'АИ резиме')}</button>`;
    // "This week" (myday-view.js): submitted and approved reports, who has not submitted,
    // requests waiting for a decision, and the reports waiting for this person's signature
    return GF.viewHead('exec_overview', 'exec_sub', briefBtn)
      + (GF.WWF && GF.WWF.weekPanel ? GF.WWF.weekPanel() : '')
      + kpis
      + `<div id="exec-brief" class="exec-brief" style="display:none"></div>`
      + strips
      + `<div class="exec-grid"><div class="exec-col">${matrix}${pipeline}</div><div class="exec-col">${risk}</div></div>`;
  },

  /* ── Team: people & roles management ───────────────────── */
  team() {
    // Deactivated accounts are kept in GF.PEOPLE (not deleted) so their
    // existing task cards still resolve a name/avatar, but they must not
    // reappear in the active roster list itself.
    const ids = Object.keys(GF.PEOPLE).filter(id => !GF.PEOPLE[id].inactive);
    // The Team nav item renders for everyone (render.sidebar has no per-role
    // filter); the add/edit/remove controls are the real gate — provisioning is
    // admin or a department manager only (executives see the roster read-only).
    // integrate.js defines canProvision; fall back to the perms gate if it
    // hasn't loaded yet.
    const canManage = GF.WWF && GF.WWF.canProvision ? GF.WWF.canProvision() : GF.can('team');

    // ── Per-person REAL aggregates for the Mass Weed roster stat bars ──────
    // Computed from the SAME live weekly task data every other view reads
    // (GF.weekTasks → GF.state.tasks); archived rows are history and stay out,
    // matching dash()/exec(). No invented fields. Guarded so a demo/empty week
    // renders without throwing (the control-wiring e2e walks this view). The
    // mockup's efficiency% / shift / zone need worklog-derived data that is not
    // an app data source yet (part-owner decision) — DEFERRED below, never
    // fabricated.
    const weekly = (typeof GF.weekTasks === 'function'
      ? GF.weekTasks(GF.state.selWeek) : (GF.state.tasks || [])).filter(t => t && !t.archived);
    const owned = Object.create(null), doneBy = Object.create(null), load = Object.create(null);
    weekly.forEach(t => {
      if (t.owner) {
        owned[t.owner] = (owned[t.owner] || 0) + 1;
        if (t.status === 'done') doneBy[t.owner] = (doneBy[t.owner] || 0) + 1;
      }
      [t.owner, ...(t.helpers || [])].forEach(pid => { if (pid) load[pid] = (load[pid] || 0) + 1; });
    });
    const maxLoad = Math.max(1, ...Object.values(load));   // ≥1 → never divide by zero
    const barTier = v => v >= 80 ? 'hi' : v >= 50 ? 'mid' : 'lo';

    const cards = ids.map(id => {
      const p = GF.PEOPLE[id];
      const isMe = id === GF.state.user;
      // Real per-person figures (all default to 0 for someone with no weekly
      // task involvement — the completion bar then yields to an honest note).
      const own = owned[id] || 0, dn = doneBy[id] || 0;
      const rate = own ? Math.round(dn / own * 100) : 0;
      const ld = load[id] || 0, loadPct = Math.round(ld / maxLoad * 100);
      return `<div class="team-card ${isMe?'me':''}">
        <div class="team-top"><div class="mwtm-hex">${GF.avatar(id,46)}</div>
          <div style="flex:1;min-width:0">
            <div class="tc-name">${GF.esc(p.name)}${isMe?` <span class="tc-you">${GF.t('you')}</span>`:''}</div>
            <div class="tc-role">${GF.esc(GF.roleLabel(p.role))}</div>
          </div></div>
        <div class="tc-dept">${p.dept
          ? `<span class="dept-dot" style="background:${GF.dep(p.dept).color}"></span>${GF.esc(GF.depName(p.dept))}`
          : `<span class="dept-dot" style="background:var(--ink-3)"></span>${GF.esc(GF.roleLabel(p.role))}`}</div>
        <div class="mwtm-stats">
          ${own ? `<div class="mwtm-stat">
            <div class="mwtm-stat__head"><span class="mwtm-stat__name">${AL('Completed this week','Завршени оваа недела')}</span>
              <span class="mwtm-stat__val">${dn}/${own} · ${rate}%</span></div>
            <div class="mw-stat__track"><div class="mw-stat__fill mw-stat__fill--${barTier(rate)}" style="transform:scaleX(${(rate/100).toFixed(3)})"></div></div>
          </div>`
          : `<div class="mwtm-quiet">${AL('No tasks owned this week','Нема сопствени задачи оваа недела')}</div>`}
          <div class="mwtm-stat">
            <div class="mwtm-stat__head"><span class="mwtm-stat__name">${AL('Active load','Активно оптоварување')}</span>
              <span class="mwtm-stat__val">${ld} ${ld===1?AL('task','задача'):AL('tasks','задачи')}</span></div>
            <div class="mw-stat__track"><div class="mwtm-fill" style="transform:scaleX(${(loadPct/100).toFixed(3)})"></div></div>
          </div>
          <div class="mwtm-defer" title="${GF.esc(AL('Efficiency, shift and zone need worklog-derived data that is not an app data source yet (pending a part-owner decision).','Ефикасноста, смената и зоната бараат податоци од дневник што сè уште не се извор во апликацијата (во исчекување на одлука од сопственик).'))}">${AL('Efficiency · shift · zone — awaiting worklog data','Ефикасност · смена · зона — во исчекување податоци')}</div>
        </div>
        <div class="tc-actions">
          ${isMe?`<span class="tc-active">${GF.icon('check','icon','var(--green)')}${GF.t('active')}</span>`:''}
          <div class="spacer"></div>
          ${canManage?`<button class="icon-btn btn-sm" title="${GF.t('edit')}" onclick="GF.openUser('${id}')">${GF.icon('settings')}</button>`:''}
          ${canManage && ids.length>1?`<button class="icon-btn btn-sm" title="${GF.t('remove')}" onclick="GF.removeUser('${id}')">${GF.icon('trash')}</button>`:''}
        </div>
      </div>`;
    }).join('');
    const addBtn = canManage
      ? `<button class="btn btn-sm" onclick="GF.WWF.openDeletedUsers()">${GF.icon('box','icon')}${AL('Removed accounts','Отстранети сметки')}</button>`
        + `<button class="btn btn-orange btn-sm" onclick="GF.openUser()">${GF.icon('plus','icon','currentColor')}${GF.t('add_user')}</button>`
      : `<span class="role-lock">${GF.icon('shield','icon','var(--ink-3)')}${GF.t('view_only')}</span>`;
    // Departments and their heads (ADMIN): the head is who a handoff to the
    // department is addressed to (A-3), and PATCH /departments had no screen
    // (review 2026-09-27, INV-06 / R2-FE-14).
    const isAdmin = !!(GF.WWF && GF.WWF.isAdmin && GF.WWF.isAdmin());
    const deptStrip = isAdmin && (GF.DEPTS || []).length
      ? `<div class="team-depts" style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px">${GF.DEPTS.map(d => {
          const head = d.head_user_id && GF.PEOPLE[d.head_user_id];
          return `<div class="team-dept" data-dept="${GF.esc(d.id)}" style="display:flex;align-items:center;gap:8px;padding:6px 10px;border:1px solid var(--line);border-radius:9px;background:var(--surface-2)">
            <span class="dept-dot" style="background:${d.color}"></span>
            <span style="font-size:12.5px;font-weight:600">${GF.esc(GF.depName(d.id))}</span>
            <span style="font-size:11.5px;color:var(--ink-3)">${head ? GF.esc(head.name) : AL('no head', 'без раководител')}</span>
            <button class="icon-btn btn-sm" title="${GF.esc(AL('Set head', 'Постави раководител'))}" onclick="GF.WWF.openDeptHeadForm('${GF.esc(d.id)}')">${GF.icon('user')}</button>
          </div>`; }).join('')}</div>`
      : '';
    return GF.viewHead('team','team_sub', addBtn)
      + `<div class="team-count">${ids.length} ${GF.t('members')} · ${GF.t('your_role')}: <b>${GF.roleLabel(GF.curRole())}</b></div>`
      + deptStrip
      + `<div class="team-grid">${cards}</div>`;
  },
};

/* On-demand AI executive brief for the Executive Overview. Concise by design;
   full editable AI reports live in the Document Engine. Defensive: handles
   AI-unavailable and errors without breaking the view. */
GF.execBrief = async () => {
  const el = GF.$('exec-brief'); if (!el) return;
  el.style.display = 'block';
  el.innerHTML = `<div class="exec-brief-load">${GF.icon('sparkle', 'icon')}${AL('Generating executive brief…', 'Генерирам извршно резиме…')}</div>`;
  try {
    // Backend InvokeReq requires `input` (see backend/app/api/ai.py) — the
    // week rides along in `context` as the REAL backend week uuid, same as
    // GF.ai.summary does.
    const wk = GF.calendar.weeks[GF.state.selWeek];
    const r = await GF.API.ai('weekly_summary', {
      input: AL('Summarize this week for the executive team: completion, risks, blockers, cross-department handoffs. Bullet points.',
                'Резимирај ја оваа недела за извршниот тим: завршеност, ризици, блокади, меѓусекторски предавања. Кратки точки.'),
      context: { week_id: wk && wk.realId },
    });
    if (r && r.available === false) {
      el.innerHTML = `<div class="exec-brief-off">${r.reason === 'letta_unreachable'
        ? AL('The AI service is unreachable right now — try again shortly.', 'АИ сервисот моментално е недостапен — обидете се повторно наскоро.')
        : AL('AI is not configured for this workspace.', 'АИ не е конфигуриран за овој простор.')}</div>`;
      return;
    }
    const text = (r && (r.output || r.summary || r.text)) || AL('No summary available.', 'Нема достапно резиме.');
    el.innerHTML = `<div class="exec-brief-head">${GF.icon('sparkle', 'icon')}<b>${AL('AI executive brief', 'АИ извршно резиме')}</b>
        <button class="exec-brief-x" title="${AL('Dismiss', 'Затвори')}" onclick="GF.$('exec-brief').style.display='none'">${GF.icon('x')}</button></div>
      <div class="exec-brief-txt">${GF.esc(text)}</div>`;
  } catch (e) {
    el.innerHTML = `<div class="exec-brief-off">${AL('Could not generate the brief', 'Не можев да генерирам резиме')}: ${GF.esc(e && e.message || '')}</div>`;
  }
};
