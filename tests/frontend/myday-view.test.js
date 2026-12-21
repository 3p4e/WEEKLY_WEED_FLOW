'use strict';

/* ══════════════════════════════════════════════════════════════════════
   web/gf/myday-view.js — GF.views.myday, the personal "today" screen.

   Regression coverage for doneToday(): a completed task used to be treated
   as "completed today" whenever completed_date was missing at all
   (`completed_date ? completed_date === todayISO() : true`), not only when
   it genuinely matched today. A task that finished days ago but never had a
   completed_date recorded (a data-quality gap, or an older import) would
   permanently show up under "Completed earlier" on My Day. The fix drops
   the fallback: a done task with no completed_date belongs in neither the
   "open" bucket (status is done) nor the "done today" bucket (no date match)
   — it is excluded from the today view entirely, the same "no date → not
   today" convention isToday() already applies to a task with no `due`.
   ════════════════════════════════════════════════════════════════════ */

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGF, FROZEN_LOCAL_ISO } = require('./helpers/gf-window.js');

// myday-view.js assumes GF.WWF/GF.views already exist and calls
// GF.WWF._registerFullPageView at load time, plus fires an async
// GF.API.approvalsPending() the first time GF.views.myday() runs — stub the
// minimum surface, the same way report-view.test.js does for its sibling
// full-page view.
const PRE = `
  window.GF = window.GF || {};
  window.GF.views = window.GF.views || {};
  window.GF.WWF = window.GF.WWF || {};
  window.GF.WWF._registerFullPageView = function () {};
  window.GF.render = { all: function () {} };
  window.GF.API = { user: { id: 'u1' }, approvalsPending: function () { return Promise.resolve({ mine: [] }); } };
  // GF.progress is render.js's, not loaded here — row() calls it to decide
  // whether to show a progress percentage; a simple stand-in is enough.
  window.GF.progress = function (t) { return t.progressPct || 0; };
`;

function loadMyday() {
  const h = loadGF({ files: ['data.js', 'core.js', 'myday-view.js'], preScript: PRE });
  const { GF } = h;
  GF.PEOPLE = { u1: { name: 'Marko Petrov', role: 'operator' } };
  GF.state.user = 'u1';
  // The frozen clock (helpers/gf-window.js) is 2026-07-30, a Thursday.
  GF.state.tasks = [];
  return h;
}

// weekId must match core.js's load-time `GF.state.selWeek = GF.calendar.todayId`
// (not a bare 0) — GF.weekTasks (myTasks() here) filters on t.weekId === that
// id, same gotcha workload-view.test.js documents.
function baseTask(GF, over) {
  return Object.assign({
    id: 'T-1', title: 'Trim batch P160012', dept: 'prod', owner: 'u1', helpers: [],
    status: 'done', pr: 'medium', days: ['Thu'], weekId: GF.calendar.todayId,
  }, over || {});
}

test('a done task with NO completed_date is excluded from today\'s done bucket, not defaulted into it', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.state.tasks = [baseTask(GF, { completed_date: undefined })];
  const html = GF.views.myday();

  assert.equal(html.includes('Trim batch P160012'), false,
    'a done task with no completed_date must not surface anywhere on My Day (neither open — it is done — nor done-today — no date match)');
  h.close();
});

test('a done task WITH completed_date === today renders under "Completed earlier"', () => {
  const h = loadMyday();
  const { GF } = h;
  assert.equal(GF.todayISO(), '2026-07-30', 'sanity: frozen clock is 2026-07-30 (' + FROZEN_LOCAL_ISO + ')');
  GF.state.tasks = [baseTask(GF, { id: 'T-2', title: 'Calibrate pH meter', completed_date: '2026-07-30' })];
  const html = GF.views.myday();

  assert.ok(html.includes('Calibrate pH meter'), 'a task genuinely completed today must still render');
  h.close();
});

test('a done task completed on an earlier day (not today) is still excluded — unaffected by the fix', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.state.tasks = [baseTask(GF, { id: 'T-3', title: 'Old finished job', completed_date: '2026-07-20' })];
  const html = GF.views.myday();

  assert.equal(html.includes('Old finished job'), false,
    'a task completed on a different day must not appear under today\'s completed group');
  h.close();
});

test('an open (not-done) task scheduled for today still renders, unaffected by doneToday', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.state.tasks = [baseTask(GF, { id: 'T-4', title: 'Swab room 3', status: 'working', completed_date: undefined })];
  const html = GF.views.myday();

  assert.ok(html.includes('Swab room 3'), 'an open task for today must still appear in the Today list');
  h.close();
});

/* "This week" (GET /me/week, Stage 3 of docs/IMPROVEMENT-PLAN-2026-12.md): what
   is mine across the week and where my department's report stands. */
const WEEK = {
  deadline: '2026-07-31', tasks: { overdue: 2, blocked: 0, due_today: 1 },
  signatures: [{ document_id: 'd9', step: 'reviewed' }],
  report: { status: 'locked', rows: 7, next: 'reviewed', mine: false, steps: [
    { step: 'prepared', label: 'QC Manager', signed_by: 'Ana Q' },
    { step: 'reviewed', label: 'QA', signed_by: null },
    { step: 'approved', label: 'QP', signed_by: null }] },
};

test('This week: counts link to their screens, the report is steps, the next step names who is awaited', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.WWF._myday.week = WEEK;
  const html = GF.views.myday();
  assert.match(html, /id="md-week"/);
  // what needs the person comes as tiles, each with its own action; a zero count is not shown
  assert.match(html, /class="gf-tile gf-tile--bad" data-mw="mywork"[\s\S]*?<span class="n">2<\/span><span class="t">Tasks past their date/);
  assert.match(html, /class="gf-tile gf-tile--warn" data-mw="signoffs"[\s\S]*?<span class="n">1<\/span><span class="t">Report awaiting your signature/);
  assert.match(html, /<span class="n">1<\/span><span class="t">Due today/);
  assert.doesNotMatch(html, /Blocked tasks/, 'blocked tasks are counted on the late tile only when there are late ones; here none are blocked');
  assert.equal((html.match(/class="gf-step" data-done="1"/g) || []).length, 2, 'registers filled and prepared');
  assert.equal((html.match(/class="gf-step" data-done="0"/g) || []).length, 2);
  assert.match(html, /Ana Q/);
  assert.match(html, /Waiting for: QA/);
  assert.match(html, /report due 31\.07\. 14:00/);
  h.close();
});

test('This week: my line to sign, nothing started, and nothing to show', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.WWF._myday.week = Object.assign({}, WEEK, { report: Object.assign({}, WEEK.report, { mine: true }) });
  assert.match(GF.views.myday(), /data-mw-act="sign"/);
  GF.WWF._myday.week = Object.assign({}, WEEK, { report: { status: 'none', rows: 0, steps: null, next: null, mine: false } });
  const none = GF.views.myday();
  assert.match(none, /data-mw-act="registers"/);
  assert.match(none, /data-mw-act="report"/);
  // an operator with nothing overdue: the panel stays out of the way
  GF.WWF._myday.week = { deadline: '2026-07-31', tasks: { overdue: 0, blocked: 0, due_today: 0 }, signatures: [], report: null };
  assert.doesNotMatch(GF.views.myday(), /id="md-week"/);
  h.close();
});

test('This week for an executive: submitted and approved, who has not submitted, requests to decide', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.WWF._myday.week = { deadline: '2026-07-31', tasks: { overdue: 0, blocked: 0, due_today: 0 }, signatures: [],
    report: null, executive: { departments: 9, submitted: 7, approved: 4, undecided: 3, not_submitted: [
      { department_id: 'a', name: 'Warehouse and Logistics', name_mk: 'Магацин и логистика', status: 'draft' },
      { department_id: 'b', name: 'Procurement', name_mk: 'Набавки', status: 'none' }] } };
  // the panel is shared: the department home and the executive overview render the same thing
  const html = GF.WWF.weekPanel();
  assert.match(html, /id="mw-exec"/);
  assert.match(html, /<b>7<\/b> \/ 9 departments have submitted · <b>4<\/b> approved/);
  assert.match(html, /data-mw="decisions"[^>]*><b>3<\/b> requests waiting for a decision/);
  assert.match(html, /Not submitted yet: Warehouse and Logistics, Procurement/);
  assert.match(html, /data-mw-act="execreport"/);
  // all in, nothing to decide: the line stays, the button and the list go
  GF.WWF._myday.week.executive = { departments: 9, submitted: 9, approved: 9, undecided: 0, not_submitted: [] };
  const done = GF.WWF.weekPanel();
  assert.match(done, /<b>9<\/b> \/ 9/);
  assert.doesNotMatch(done, /data-mw="decisions"|Not submitted yet/);
  h.close();
});

test('This week: a late report is said in red, for the manager and for the executive', () => {
  const h = loadMyday();
  const { GF } = h;
  const rep = Object.assign({}, WEEK.report, { status: 'draft', next: 'prepared', mine: true });
  GF.WWF._myday.week = Object.assign({}, WEEK, { report: Object.assign({}, rep, { late: true }) });
  assert.match(GF.WWF.weekPanel(), /id="mw-late"[^>]*>⚠ This week's report is late/);
  GF.WWF._myday.week = Object.assign({}, WEEK, { report: Object.assign({}, rep, {
    late: false, last_week: { period: '2026-W30', status: 'none', document_id: null } }) });
  const last = GF.WWF.weekPanel();
  assert.match(last, /Last week's report \(2026-W30\) was not submitted/);
  assert.match(last, /data-mw-act="lastweek"/);
  GF.WWF._myday.week = Object.assign({}, WEEK, { report: Object.assign({}, rep, { late: false, last_week: null }) });
  assert.doesNotMatch(GF.WWF.weekPanel(), /id="mw-late"/);
  // executive: after the deadline the late list replaces "not submitted yet" for the same week
  const dep = [{ department_id: 'a', name: 'Procurement', name_mk: 'Набавки', status: 'none' }];
  GF.WWF._myday.week = { deadline: '2026-07-31', tasks: { overdue: 0, blocked: 0, due_today: 0 }, signatures: [], report: null,
    executive: { departments: 9, submitted: 8, approved: 2, undecided: 0, not_submitted: dep,
                 late: dep, late_week: '2026-W31', late_is_this_week: true } };
  const ex = GF.WWF.weekPanel();
  assert.match(ex, /id="mw-exec-late"[^>]*>Late \(2026-W31\): Procurement/);
  assert.doesNotMatch(ex, /Not submitted yet/);
  h.close();
});

test('"Do this next" names the most urgent open task of today, with a Mark done button; none when nothing is open', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.state.tasks = [baseTask(GF, { id: 'T-low', title: 'Sweep room 3', status: 'todo', pr: 'low' }),
    baseTask(GF, { id: 'T-hi', title: 'HPLC potency P050123', status: 'todo', pr: 'critical' })];
  const html = GF.views.myday();
  const m = /<div class="md-next" id="md-next">([\s\S]*?)<\/button>/.exec(html);
  assert.ok(m, 'the card renders');
  assert.ok(m[1].includes('HPLC potency P050123') && !m[1].includes('Sweep room 3'), 'the critical task comes first');
  assert.ok(m[1].includes("GF.WWF.mdDone('T-hi')") && m[1].includes('1 more after this'), 'Mark done goes through the undo path');
  assert.ok(html.startsWith('<div class="md-grid">') && html.includes('<div class="md-margin">'), 'the layout hooks are there');
  GF.state.tasks = [baseTask(GF, { status: 'done', completed_date: GF.facilityToday() })];
  assert.equal(GF.views.myday().includes('md-next'), false);
  h.close();
});

test('"Do this next": a task past its date (any week) comes before today\'s tasks, oldest first', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.state.tasks = [baseTask(GF, { id: 'T-today', title: 'Today critical', status: 'todo', pr: 'critical' }),
    baseTask(GF, { id: 'T-old', title: 'Late since June', status: 'todo', due: '2026-06-02', weekId: -40, days: [] }),
    baseTask(GF, { id: 'T-older', title: 'Late since May', status: 'todo', due: '2026-05-04', weekId: -44, days: [] }),
    baseTask(GF, { id: 'T-other', title: 'Someone else, late', status: 'todo', due: '2026-04-01', owner: 'u2', days: [] })];
  const html = GF.views.myday();
  const m = /<div class="md-next" id="md-next">([\s\S]*?)<\/button>/.exec(html);
  assert.ok(m[1].includes('Late since May') && m[1].includes('past its date'), 'the oldest late task of mine leads');
  assert.ok(m[1].includes('2 more after this'), 'the queue counts the other late task and today\'s');
  h.close();
});

test('"Do this next" on a task finished elsewhere opens that screen first; Mark done stays as the second button', () => {
  const h = loadMyday();
  const { GF } = h;
  GF.state.tasks = [baseTask(GF, { id: 'T-reg', title: 'Fill the drying log', status: 'todo', pr: 'high', attrs: { step: 'registers' } })];
  const card = GF.views.myday().split('id="md-next"')[1].split('md-strip')[0];
  assert.ok(card.includes(`data-step="registers"`) && card.includes("GF.setView('registers')"));
  assert.ok(card.includes("GF.WWF.mdDone('T-reg')"), 'Mark done is still there');
  GF.state.tasks = [baseTask(GF, { id: 'T-x', title: 'Odd step', status: 'todo', attrs: { step: 'javascript:alert(1)' } })];
  const c2 = GF.views.myday().split('id="md-next"')[1].split('md-strip')[0];
  assert.equal(c2.includes('data-step'), false, 'only the known steps route');
  h.close();
});
