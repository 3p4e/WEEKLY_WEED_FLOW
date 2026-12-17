# Workbook feature inventory — Purely Plant department workbooks + executive compile (2026-12)

Source of truth read: `/home/user/coa_track` (read-only), workbook `VERSION` = `2026.12.12-1`.
Paths below are relative to `coa_track/docs/departments/workbook/` unless prefixed `exec:` (=`coa_track/docs/reports/exec_src/exec_app.js`)
or `WWF:` (this repo). Line numbers are from the files as read on 2026-12-17.

Purpose: give WWF a precise list of what the nine single-file workbooks and the executive overview do, so the
backend/web app can absorb them. Section/field definitions are exhaustive because they drive the schema.

Conventions used in the workbooks (apply everywhere):
- Every label/option is bilingual `"Македонски | English"`; the **stored value of a select is the full bilingual string**
  (e.g. `"Завршено | Completed"`). Matching is done by regex on either half (e.g. `/заврш|complet/i`).
- People are named by role (R12/R23 rulings). Names typed next to roles are "typed names, not signatures".
- Field types: `text` (default), `textarea`, `select` (`opts`), `date` (YYYY-MM-DD, year 2000–2100), `number`
  (`min`/`max` = refuse; `wmin`/`wmax` = flag), `amount` (MKD excl. VAT, parsed by `parseAmount`), `days` (Mon..Sun toggles,
  stored as comma list of `"Пон | Mon"`…), `log` (textarea with "+ dated note" button). `lst` = suggestion list (free text allowed).
- Field flag `decision:true` → AI never fills it. Section flag `decision`/`noagent` → section is not an AI target at all.
- Section shapes: `task:true` (task list), `kind:"text"` (list of `{text}` paragraphs), `auto:"<fn>"` (calculated, read-only),
  `fill:"<fn>"` (button that generates rows), `sum:"amt"` (money total footer), `num:"И"` (auto-numbered rows), `rules:[…]` (row checks).
- Every built page = `template.html` + shared `src/*` + one department `CFG` JSON (`build_workbooks.py:789-846`).

---

## 1. Common engine (all nine departments)

### 1.1 Tabs / modes (`template.html:20-27`)

| Mode id | Title | Store | Present in |
|---|---|---|---|
| `weekly` | Неделен план/извештај / Weekly plan/report | `DB.weeks[<ISO week>]` | all |
| `annual` | Годишен извештај <Y> | `DB.annual` | all |
| `ops` | Оперативен извештај <Y> | `DB.ops` | all |
| `plan` | План, патоказ и буџет <Y+1> | `DB.plan` | all |
| `cplan` | Годишен план за одгледување | `DB.cplan` | **Cultivation only** (`CFG.cplan`) |
| `dplan` | План за сушење и обработка | `DB.dplan` | **Production only** (`CFG.dplan`) |
| `settings` | Поставки и AI | `DB.meta` + localStorage | all |

Labels are written for 2026/2027 and shifted by `yShift` to the reporting year `Y` (`DB.meta.year`); annual/ops/plan of other
years are parked in `DB.years[<year>] = {annual, ops, plan}` and restored on switch (`setYear`, `template.html:150-167`).
Weeks are never moved by a year switch.

Top bar (all tabs): page language (both / mk / en), theme, speech language (auto/mk-MK/en-US/sq-AL), week navigator
(weekly only: ◀ ▶ "This week", `<input type=week>`), export buttons: Check-before-export, PDF, Word, Markdown, and on
non-weekly tabs "For the executive overview (.json)" (`template.html:552-565`).

### 1.2 Database shape (per department, `template.html:124`)

```
DB = { meta:{ role, prepared /*name*/, year, saved /*ISO*/, example?, planAccepted:{ "<year>":{by, at, added} } },
       weeks:{ "YYYY-Www": { <sectionId>: [row…], _meta:{s0,s1,s2 /*sign-off lines*/}, _lock:{by, at, seed?} } },
       annual:{ <sectionId>:[row…] }, ops:{…}, plan:{…}, cplan:{…}, dplan:{…, _import:{generated, loaded, file, n, older, changes[]}},
       years:{ "<year>":{annual, ops, plan} }, log:[{action, week, by, at, reason?, …extra}] }
```
Every row has `id` (8-char random). Hidden row keys used by the engine: `src` (identity of the original row when carried),
`_from` (week a register row was carried from), `_ai` (date added through AI) + `_aisrc` (what it was read from),
`no` (issue number). Log entries are append-only and survive backup loads and "delete all data".

### 1.3 Task model (`build_workbooks.py:59-85`, editor `template.html:1270-1340`)

Fields in editor order, grouped (`g`):

| Group | key | label | type / options |
|---|---|---|---|
| Basics | `title` | Задача / Task | text |
| | `desc` | Опис / Description (UI shows it as "What was done") | textarea |
| | `type` | Вид / Type | select = department `types` (see §2) |
| | `area` | Подрачје / Area / location | text, list = dept `areas` + dept rooms |
| | `project` | Проект (за годишниот извештај) / Project | text, list = annual projects + roadmap milestones + task projects |
| Schedule | `status` | Статус | select `STATUS` = Планирано/Planned, Во тек/In progress, Завршено/Completed, Одложено/Postponed, Блокирано/Blocked |
| | `prio` | Приоритет | select `PRIO` = Висок/High, Среден/Medium, Низок/Low |
| | `start` | Почеток / Start | date |
| | `end` | Крај (рок) / End (due) | date |
| | `progress` | Напредок % | number 0–100 step 5 (clamped, rounded on save) |
| | `carried` | Пренесена од претходна недела | select Да/Yes, Не/No |
| | `days` | Работни денови / Work days | days (comma list of `WD` labels) |
| People | `owner` | Одговорен (улога) | text, list = dept `owners` |
| | `helpers` | Помагачи (улоги) | text, list = dept `owners` |
| Details | *dept attrs* | see §2 per department | text (some with list) |
| | `ref` | Документ / запис (шифра од регистарот) | text |
| | `deps` | Зависи од (задача / сектор) | text |
| | `tags` | Ознаки (comma-separated) | text |
| | `check` | Чек-листа (one step per line; `[x]` = done) | textarea |
| Result | `blocker` | Причина за блокада (**required when Blocked**) | textarea |
| | `outcome` | Резултат (**required when Completed**) | textarea |
| | `why` | Зошто е важна / Why it matters | textarea |
| | `notes` | Белешки за напредок (dated) | log |

Engine-only task keys: `done` (completion date, set to today when status→Completed), `src`, `rolls` (times rolled forward),
`rep:"1"` (routine task), `dd` (comma list of ISO dates ticked done on the weekly board), `pk` (plan key, e.g.
`cp:<batchKey>:harvest`, `dp:<cref>:hang`, `plan:rm:<roadmapRowId>`), `plan` (label "План 2027 | Plan 2027"), `act`/`est` (legacy hours,
cleared on carry), `_ai`, `_aisrc`, `batch` (Production plan tasks).

Export columns (`TASK_X`, `build_workbooks.py:85`): title, type, owner, status, prio, start, end, progress, blocker, outcome, ref;
all other non-empty fields go into "Details per task".

**Status/priority normalisation for exchange** (`template.html:924-931`):
- `isDone(t)` = status matches `/заврш|complet/`; if no status, progress ≥ 100.
- `STC(label)` → `completed` (`заврш|complet`) · `stuck` (`блок|block`) · `postponed` (`одлож|postpon`) · `ongoing` (`во тек|progress`) ·
  `review` (`преглед|review` — no such option in STATUS, tolerated from other sources) · else `pending`.
- `PRC(label)` → `high` / `low` / else `normal`.
- Reverse map for the AI agent: `ST_MAP = {planned, in_progress, completed, postponed, blocked}` (`template.html:421`).

**Task save rules** (`editRow` save, `template.html:1314-1333`): ≥1 field filled; amount parse (foreign currency refused);
blocking row rules; dates must be 2000–2100; `end ≥ start`; progress clamped 0–100; Blocked needs `blocker`, Completed needs
`outcome`; Completed → `progress=100`, `done=today`; progress 100 with no status → Completed; leaving Completed (`reopen`)
clears `done` and 100 %. Inline status change in the list opens a one-field question (`closeAsk`) for outcome/blocker.

**Task list UI** (`renderTasks`, `template.html:603-667`): week status bar (done/in progress/in review/blocked/postponed/planned +
late count + average progress); filter by text, status (incl. `__open` not completed, `__od` overdue), type, owner; sort by
start/end/prio/status/progress/title; 60 shown, "show more" +60; open tasks first, finished folded; per-task week ruler (Mon–Sun),
due badge (late N d / today / N d left), checklist count `☑ d/n`, badges Carried / Overdue / area / "📅 Plan <year>".
Per-row actions: edit, duplicate (resets to Planned, strips src/rolls/done/outcome/notes/blocker), delete with 8-s Undo.

### 1.4 Carry-over, routine and plan-derived tasks (`wireTasks`, `template.html:668-713`)

| Button | What it does | Identity rule |
|---|---|---|
| ↪ Carry from previous week | copies previous week's tasks that are not done, not postponed and not routine; sets `carried="Да \| Yes"`, keeps status, clears `act/est/done/outcome` | `src = t.src \|\| t.id`; skipped if a row with same `src`/`id` exists |
| (same click) Plan from last week | modal lists last week's `next` rows not yet converted; ticked ones become Planned tasks `{title:task, owner, start, end:due, prio}` | `src = "nx:" + nextRow.id` |
| 🔁 Repeat the routine tasks | copies last week's routine tasks (`rep==="1"` or notes say "predefined/routine task") with start/end +7 days, status Planned, progress 0, `rep:"1"`; drops `dd` ticks | dedupe on `title@start` |
| ⇥ Roll to next week | pushes unfinished, non-postponed, non-routine tasks into next week (refused if next week locked); `rolls+1` | `src` |
| ＋ From template | dept `templates[]` (`{title,type,area,days}`) → new Planned/Medium task, start = Monday, end = Monday+days−1 | — |
| 🗓 Daily tasks by process | see §1.6 | dedupe `title@start` |
| ↪ Open from last week (registers) | for registers that "carry" (have a `status` select with a Closed option, not task/text/auto) copies previous week's not-closed rows; `_from = prevWeek`; numbered lists drop `no` | `src` |

Register "closed" test: `/затвор|closed|решен|resolved|заврш|complet/` (`rowClosed`). Year-level "closed" adds
`одобрен|approved|прифат|accepted` (`isClosed`).

### 1.5 Checklists
`check` textarea, one step per line, `[x]` prefix = done. Counted `{n, d}` (`template.html:63`); exported as
`checklist:[{text, done}]` and `subtasks:{total, done}` (`cleanT`).

### 1.6 Daily tasks by process + weekly board (`src/daily_tasks.js`, all 9 departments)

- Config `CFG.cdaily = [{id, t, type, owner, rooms:[names]|[], items:[{t, r}]}]` (per department, §2). Repeat codes `r`:
  `d` every day, `wd` Mon–Fri, `3` Mon/Wed/Fri, `2` Tue/Fri, `w` once a week (Mon), `b` per batch / when needed (no default days)
  (`daily_tasks.js:6-7`).
- Dialog: choose process → rooms (Cultivation also shows which plan batch is in each room that week via `cpBatchIn`) →
  tick items, adjust days, optionally add an own item → mode "one task with marked days" or "one task per day".
- Each created task: `title = "<item> — <room>"`, `type` = process type, `area` = room, `owner` = process owner, Planned/Medium,
  `start/end` = first/last chosen day, `days`, `ref` = batches in the room, `rep:"1"`, `project` = process title, notes "predefined task, repeat: …".
- Weekly section `c_days` (auto `dt_days`, inserted right after Tasks in every workbook, `build_workbooks.py:816-818`):
  board by process × day: ✔ done · ◐ done in some rooms · ● under way/today · ○ planned · ! not done & day passed · ✕ blocked.
  Clicking a mark ticks the day in `t.dd` for all tasks of that row; all days ticked → Completed (+auto outcome "Done as per
  the daily schedule"), some → In progress with proportional progress (`daily_tasks.js:99-112`).

### 1.7 Week model, sign-off, lock/submit (`template.html:49-76, 841-873`)

- Week key: ISO 8601 `"YYYY-Www"` (`isoWeek`, Thursday rule); `weekMon` = Monday UTC.
- Report window = Mon..Sun of the week; plan window = next Mon..Sun (`mgmtJSON.week.report/plan`).
- Report reference: `weekRef = "<CODE>-YYYY-Www"` e.g. `QC-2026-W50`.
- Week sheet: three sign-off text inputs `_meta.s0..s2` labelled by the department's `sign` roles; `s0` defaults to
  `"<role> — <name>"` from Settings; stored typed names, not signatures.
- **Submit**: asks "Submitted by" (required); shows non-blocking list: tasks blocked w/o reason, completed w/o outcome, overdue,
  open tasks w/o owner (unless postponed), issues not closed with no `due` and not `pending`. Sets
  `_lock = {by, at}` and log "Submitted". Locked week: all add/edit/delete/carry/AI controls removed; every write re-checks `canWrite`.
- **Unlock**: reason ≥ 10 non-space chars + "Unlocked by" (required) → deletes `_lock`, log "Unlocked" with reason.
- **Deadline rules**: task overdue = not done and `end < today` (local date). Register row late = not closed, `pending ≠ Yes`,
  and any date field in `DUE_KEYS = [due, next, valid, delivery, need]` < today (`delivery` ignored once `recv` set)
  (`template.html:569-582`). Issues: must have `due` or `pending=Yes` (flagged at submit). Facility timezone is the browser's.
- First-run card (`startCard`): role, name, choose autosave file.

### 1.8 Common weekly sections (wrapper `weekly()`, `build_workbooks.py:88-101`)

Order: [module week sections] · `key` · `tasks` · `c_days` · *department registers* · `issues` · `next`.

| id | title | shape | fields (key: label — type/options) |
|---|---|---|---|
| `key` | Најважно оваа недела / Key points this week | kind text | `text` |
| `tasks` | Задачи / Tasks | task | §1.3 |
| `c_days` | Дневен распоред по процес / Daily schedule by process | auto `dt_days` | — |
| `issues` | Проблеми, ризици и потребни одлуки / Issues, risks and decisions needed | numbered `И-n`, carries | `issue` textarea · `impact` textarea · `action` textarea · `owner` (list owners) · `due` date · `pending` Да/Не · `status` OPENCL (Отворено/Open, Во тек/In progress, Затворено/Closed) |
| `next` | План за следната недела / Plan for next week | table | `task` · `start` date · `due` date · `owner` (list owners) · `prio` PRIO |

Issue numbers are assigned once (`numberRows`: max+1) and never renumbered.

### 1.9 Annual report sections (`annual(metrics)`, `build_workbooks.py:114-138`) — identical for all depts

| id | title | shape | fields |
|---|---|---|---|
| `a_method` | How the figures were calculated | auto `method` | text lines: entries, distinct tasks, weeks with/without entry |
| `exec` | Executive analysis of the year | table | `theme` (list `EXEC_THEMES`, 7 themes) · `text` textarea, `ai:true` (AI draft for theme) |
| `a_type` | Work by type | auto `bytype` | Type, Entries, Completed, Share |
| `a_month` | Work by month | auto `bymonth` (bar) | Month, Entries, Completed, Ongoing/planned, Blocked (month = month of ISO-week Thursday) |
| `a_proj` | Projects calculated from the tasks | auto `autoproj` | Project, First week, Last week, Entries, Completed, Last status |
| `key` | Key results | kind text | — |
| `kpi` | Indicators <Y> | table | `ind` (list = dept `metrics`) · `val` · `unit` · `source` · `note` textarea |
| `projects` | Projects — description and state | table | `name` · `start` date · `end` date · `status` STATUS · `what` textarea · `result` textarea · `next` textarea |
| `open` | Open issues, deviations and risks | table | `item` textarea · `status` OPENCL · `action` textarea |
| `decisions` | Decisions needed from management | kind text | — (each line → an exec decision request) |
| `a_notes` | Further notes on the method | kind text | — |

`EXEC_THEMES` (`build_workbooks.py:104-110`): Volume of work; What the department achieved and with how many people; What depended
on others; Deviations: what we learned; Where we lose time and money; The bottleneck; Conclusion for 2026.

### 1.10 Operational report sections (`ops(metrics)`, `build_workbooks.py:141-164`)

| id | title | shape | fields |
|---|---|---|---|
| `summary` | Executive summary | kind text, `ai:true` | — |
| `tiles` | Headline figures | table | `val` · `label` · `source` |
| `process` | Work by process (not by logbook lines) | table | `proc` · `unit` (list: batches, samples, days, runs, deliveries, orders) · `n` number · `period` · `source` · `note` textarea |
| `volumes` | Workload and results | table | `metric` (list = dept metrics) · `val` (label "2026") · `unit` · `source` · `note` textarea |
| `o_dev` | Deviations and registers — status | auto `devsum` | Register, Items, Closed, Open (+ per-`kind` sub-rows) |
| `resources` | Resources (staff, equipment, premises) | table | `res` · `state` textarea · `need` textarea |
| `costs` | Costs <Y> | table, `sum:"amt"` | `date` date · `item` · `amt` amount · `source` · `note` |
| `basis` | Basis for the <Y+1> budget | table, `sum:"amt"` | `cat` select BUDGET · `item` · `basis` textarea · `amt` amount (empty = open) · `source` |
| `recommend` | Recommendations | kind text | — (each line → exec decision request) |
| `sources` | Sources | kind text | — |

### 1.11 Plan / roadmap / budget sections (`plan(BUDGET)`, `build_workbooks.py:170-208`)

| id | title | shape | fields |
|---|---|---|---|
| `reason` | The reasoning behind the plan | kind text, `ai:true` | — (4 parts: goal, order, financial logic, capacity) |
| `steps` | Order of steps | table | `no` number · `step` textarea · `when` · `why` textarea |
| `success` | Measures of success | table | `measure` textarea · `target` · `date` date |
| `directions` | Management directions and the department's answer | table (+ "⬇ Load directions" button) | `date` date · `dir` textarea · `due` date · `answer` textarea · `state` select (Примена/Received, Во тек/In progress, Одговорена/Answered); hidden `ref` = directive/decision id |
| `goals` | Goals | table | `goal` textarea · `target` · `date` date |
| `roadmap` | Roadmap (milestones and projects) | table, `fill:"unfinished"` | `ms` · `start` date · `end` date · `owner` · `pre` · `result` textarea · `from` |
| `p_gantt` | Roadmap by month | auto `gantt` | 12 month columns (■ work, ◆ due) |
| `budget` | Budget <Y+1> | table, `sum:"amt"` | `cat` select BUDGET · `item` · `basis` textarea · `amt` amount · `status` select (Понуда/Quote, Проценка/Estimate, Чека цена/Awaiting price, Одобрено/Approved) · `source` |
| `risks` | Risks and capacity | table | `risk` textarea · `lik` LIK · `imp` LIK · `level` LIK (empty = automatic) · `action` textarea |
| `workload` | Workload <Y> and assumptions <Y+1> | table, `fill:"workload"` | `ind` · `y26` · `y27` textarea |
| `docs` | Documents to complete and implement | table | `doc` · `state` select (Нацрт без шифра/Draft no code, Во преглед/In review, Одобрен/Approved, Во рутина/In routine) · `due` date |
| `staff` | Staff and training | kind text | — |
| `p_rec` | Recommendations and decisions for approval | kind text | — (each line → exec decision request) |
| `sources` | Sources | kind text | — |

`BUDGET` categories: Equipment; Materials and reagents; Services; Qualification and calibration; Staff and training; Premises;
Regulatory; Other. `LIK`: Ниска/Low, Средна/Medium, Висока/High. Risk level auto = `riskLevel(lik, imp)`: product of 1..3 scores;
≥6 High, ≥3 Medium, else Low (`template.html:118`). Fills: `unfinished` = every distinct unfinished task of Y + every open issue →
roadmap rows `{ms, owner, pre:deps, result:outcome|action, from:"Unfinished task <Y> (<week>, <status>)"}`; `workload` = weeks with
entries, task entries, distinct tasks, completed, row count per register (`template.html:729-744`).

**Plan acceptance into next year** (`planPopulate`/`planAcceptCard`, `template.html:751-781`): "Confirm and accept the plan for
<Y+1>" (asks accepted-by). Writes into every ISO week of Y+1 (skips locked weeks): a Planned task per roadmap row in its start
week (`pk:"plan:rm:<id>"`) plus a "Due: …" reminder task in its end week (`pk:"plan:rmd:<id>"`), `type` = first task type
containing "project" (if any), `project` = `plan = "План <Y+1> | Plan <Y+1>"`; Cultivation/Production additionally run their
`cweek`/`dweek` fill for every week. Re-accept updates (not duplicates) via `pk`; completed tasks untouched. Stored in
`DB.meta.planAccepted[<year>]`; one log entry with added/updated/locked counts.

### 1.12 Annual auto-calculations (`AUTO`, `template.html:85-116`; `autoData()` 1343)

| key | Input | Output |
|---|---|---|
| `method` | weeks of Y with any rows; all task entries | entries, distinct tasks (by `src\|\|id`), weeks with entries (range), missing week numbers, method notes |
| `bytype` | task entries | per `type`: n, completed, share % |
| `bymonth` | task entries by ISO-week-Thursday month | n, done, ongoing/planned, blocked |
| `autoproj` | tasks with `project` | first/last week, entries, completed, last status |
| `devsum` | every non-task/non-text/non-auto weekly register of Y | latest version of each row (by `src\|\|id`); items, closed, open (if a `status` field exists); sub-rows per `kind` option |
| `gantt` | `plan.roadmap` | month cells for Y+1 |
| `dt_days` | this week's tasks | daily board (§1.6) |
| `cp_*` / `dp_*` | Cultivation / Production plans | §2.10 / §2.11 |

`autoData()` evaluates **all** AUTO keys (drawn maps reduced to their table rows) and ships them as `calculated` in the annual file.
Annual tab also shows a summary card: weeks, tasks, completed, rate %, issues (`renderSummary`).

### 1.13 Budget sums (`sumInfo`, `template.html:119-120`; `parseAmount`, `src/ui.js:109-119`)
For any section with `sum:"amt"` (ops.costs, ops.basis, plan.budget): total of parsable amounts; lines with empty/unparsable amount
counted as `open`. Text: `<t> MKD · ≈ <t/eur> EUR · incl. VAT <vat>%: <t×(1+vat/100)> MKD · <open> open lines`. Constants per
build: `eur = 61.5`, `vat = 18` (`build_workbooks.py:794`). `parseAmount` accepts `1.250.000`, `1 250 000`, `12500,50`, trailing
`ден/мкд/MKD`; any EUR/€/USD/$/CHF/GBP/£ → null (refused at save with a message). Stored as plain number string.
`fmtAmount` uses space as thousands separator.

### 1.14 Row checks (`rowChecks`, `template.html:570-580`)
Per register row: number/amount not parsable → **block**; outside `min/max` → **block**; outside `wmin/wmax` → flag; each
`rules[]` item `{f: JS expression over v (numbers by key) and r (raw row), m: message, block?}` evaluated with `new Function`.
Blocking checks refuse save (editor and inline status select); flags show ⚠ badges and appear in check-before-export.

### 1.15 Validation before export (`checkDoc`, `template.html:887-917`) — non-blocking

"To check" (W):
1. Mixed Cyrillic/Latin inside a word (any string field of any row).
2. Gendered pronoun (`he/she/his/her/him/hers/himself/herself`) — use the role.
3. In text sections, `text` fields and `plan.reason`: every figure (`\d[\d.,]*\d|\d{2,}`) must appear somewhere else in the
   data (weeks/annual/ops/plan/calculated) — else "figure not found in the entries".
4. Tasks: overdue; no owner (unless postponed); no due date (unless done/postponed); blocked w/o reason; completed w/o outcome;
   status ≠ Completed but progress 100 % or `done` set. (Each with a "Show" jump button.)
5. Registers: every `rowChecks` message; late rows.
6. `risks` rows without `action`; `roadmap` rows without `end`.
7. Settings "Prepared by" (role/name) empty.

"For information" (I): section empty; text > 40 chars without `" | "` English half; open items of previous week not carried;
`sum` section lines without amount; `exec` themes without an analysis row.

### 1.16 Exports and file formats

| Export | Trigger | File name | Content |
|---|---|---|---|
| `pp-weekly-dept/2` | Week sheet → Export for management | `PP_<File>_<YYYY-Www>_management.json` | `mgmtJSON`, `template.html:932-946` (shape below) |
| `pp-dept-annual/1` | annual/ops/plan/cplan/dplan tabs → For the executive overview | `PP_<File>_<Y>_executive.json` | `annualJSON`, `template.html:947-955` |
| Backup (no `format` key) | Settings → Export database; autosave file | `PP_<File>_backup_<date>.json` / `PP_<File>_autosave.json` | `backupData()` = `{_department:{code,mk,en}, _build, _saved, _example?, _prefs:{theme, uiLang, speech, chat[≤40], chats{folders,chats}, memory[]}, …DB}`; AI key never included |
| PDF | print | `PP_<File>_<mode>[_<week>]` | A4, running header (dept, doc title), footer (prepared/submitted/printed + "not a GMP record" + build), "Page x of y"; tasks as cards; wide registers as numbered cards |
| Word | `.docx` built in-page (hand-made zip, single `document.xml`) | same base | same `docModel` |
| Markdown | `.md` | same base | same `docModel` |

`docModel` (`template.html:1358-1380`): title + meta (company, prepared by, date, "not a GMP record", build, example flag;
weekly: week, reference, status Draft/Submitted, 3 sign-off lines labelled "typed name, not a signature"). Weekly documents
start with "At a glance" (counts; late and blocked lines), drop empty sections and list them at the end. Room×week grids export
as week-run text. Exports are always bilingual regardless of page language.

`pp-weekly-dept/2` shape:
```
{format:"pp-weekly-dept/2", source:"pp-workbook/1", build, note, example?, generated:ISO, department:{code, mk, en},
 week:{key:"YYYY-Www", report:{from,to}, plan:{from,to}, label:"Wnn YYYY"}, issue:"<CODE>-YYYY-Www",
 status:"submitted"|"draft", submitted:{by, at}|null,
 signatures:{prepared, reviewed, approved, roles:[3 sign labels], typed:true},
 highlights:[key texts],
 issues:[{no:"И-n", id:"pp-wb:<code>:<src|id>", text, impact, action, owner, due|null, pending:bool, resolved:bool, status}],
 report:[{no, id:<sectionId>, mk, en, columns:[{k,mk,en}], rows:[{_id:"pp-wb:<code>:<src|id>", <field keys…>}], note:""}],   // every weekly register except tasks/issues/next/text/auto
 planner:{this_week:[cleanT(task)], next_week:[{title, status:"pending", priority, start_date, due_date, owner}]},
 summary:{tasks, completed, overdue, blocked}, log:[log entries of this week]}
cleanT = {external_ref:"pp-wb:<code>:<src|id>", title, status(STC), status_label, priority(PRC), task_type, area, project, owner, helpers,
 week_start, start_date, due_date, completed_date, progress(0–99, 100 if done), days[], outcome, blocker_reason, depends_on, tags[],
 reference_code, carried:bool, carry_over_weeks, overdue:bool, subtasks:{total,done}, description, why, checklist:[{text,done}],
 routine?, ai?, notes, attributes:{<dept attr keys>}}
```
Note: register rows in the weekly file keep only declared field keys (`_ai`, `_from`, `dd`, `pk` are dropped).

`pp-dept-annual/1` shape:
```
{format:"pp-dept-annual/1", source:"pp-workbook/1", build, note, example?, generated, department:{code,mk,en}, year:Y, plan_year:Y+1,
 eur, vat, prepared:{role, name}, calculated:autoData(),
 weeks:[{week, submitted, tasks, completed, overdue, blocked, issues_open}],
 annual|ops|plan|cultivation_plan?|drying_plan?: { <sectionId>: {mk, en, kind:"table"|"text", fields:[{k,mk,en}], rows:[raw rows], total?:sumInfo} }}
```
(auto sections excluded from packs; `cultivation_plan.c_batches.rows[].ref = key || id`).

### 1.17 Autosave / storage (`src/autosave.js`, `template.html:145-170`)

| Key / object | Scope | Holds |
|---|---|---|
| localStorage `pp-wb:<code>` | per dept | full DB JSON (only while < 1.5 MB) |
| IndexedDB `pp-wb` (v2) store `kv`, key `pp-wb:<code>` | per dept | full DB JSON (authoritative; newer `meta.saved` wins on load) |
| IndexedDB `pp-wb` store `h`, key `<code>` | per dept | File System Access handle of the autosave file |
| `pp-wb:<code>:draft` | per dept | unsaved editor draft `{mode, week, sec, rid, vals, at}` (offered back on reopen) |
| `pp-wb:<code>:seed:<id>` | per dept | marks an embedded seed (`window.__PP_SEED__`) as applied |
| `pp-wb:autosave:<code>` | per dept | `{fileName, fileAt, backupAt}`; backup reminder after 7 days |
| `pp-wb:ai-settings` | **shared by all workbooks + exec** | `{provider, key, accepted, models[], fn{}, relay?}` |
| `pp-wb:ui-lang`, `pp-wb:speech-lang`, `pp-wb:theme` | shared | UI prefs |
| `pp-wb:tts-gemini`, `pp-wb:offline-stt` | shared | Gemini read-aloud cfg; offline Whisper cfg `{on,size,ready{}}` |
| `pp-wb:ai-log` | shared | last 50 AI call diagnostics |
| `pp-wb:fab-pos` | shared | chat button position |
| `pp-suggest:v1` | **shared across workbooks** | suggestion lists by concept (≤40 each) |
| `pp-mem:<code>`, `pp-mem-cfg:<code>` | per dept | AI long-term memory, `{auto, dream, dreamN}` |
| `pp-rag:<code>` (IndexedDB kv), `pp-rag-cfg` | per dept / shared | document chunks; `{emb}` |
| `pp-chat:<code>` (legacy), `pp-chats:<code>` | per dept | chat threads `{v, cur, folders[], chats[{id,title,folder,auto,at,msgs[≤40]}]}` |
| Web Lock `pp-writer:<key>`, BroadcastChannel `pp-data` | browser | one-writer-per-workbook; other windows read-only ("Edit here" steals the lock) |

Backup load (`template.html:980-1008`): rejects files with a `format` key or another department code; filters malformed weeks;
warns if older than local data or if submitted weeks would change; merges logs; restores prefs, memory and chats.
Suggestions (`template.html:1145-1164`): concepts `batch` (batch, crop, before, after), `strain`, `room` (room, area, from, droom,
kroom, troom, proom, croom, vroom, froom), `lab`, `supplier`, `customer`, `equipment` (equip), `lot`, `program` (prog), `project`,
`ref`, `role` (owner, helpers, by, wit, checked), `department` (dept). "Save and add another" pre-fills batch/strain/room/lab/role/
department/equipment/supplier/customer/program/project. Combobox per text field: saved values, common openings (`CH_PHR` for
why/desc/outcome/blocker/action), earlier entries of the same field.

### 1.18 Import of files
- Department workbooks import: own backups; directions files `pp-exec-directives/1` (§3.6); Production imports Cultivation's
  `pp-dept-annual/1` (§2.11); any document into the AI agent / chat (below).
- Readable document types (`intake_chat.js:237-253`): images (png/jpg/webp/gif/bmp → vision), PDF (pdf.js 3.11.174 from cdnjs,
  SHA-pinned; text or page images), docx/xlsx/pptx/odt/ods/odp (in-page unzip; xlsx with date/time cell typing; tracked
  deletions removed), rtf, eml, html/xml, plain text. Refused: >40 MB, legacy doc/xls/ppt, Outlook .msg, binaries. Zip-bomb limits
  2000 entries / 40 MB entry / 120 MB total / ratio 150. Office metadata (created, modified, revisions, editing time) is read and an
  "estimated work invested" line is passed to the AI. Up to 200 files per batch; whole folders accepted.

### 1.19 AI assistant (common; `src/ai_block.js`, `src/agent.js`, `src/intake_chat.js`)

Providers (order from `ai_config.json`): `nvidia` (NIM through relay `nimRelay` Supabase function), `openrouter`, `anthropic`,
`openai`, `gemini`, `deepseek`, `xai`, `mistral`. Model per function is **fixed per provider** (`FIXED`, `ai_block.js:28-38`),
with fallback candidates; functions (`FNS`): `polish`, `bilingual`, `draft`, `sort` (intake agent), `vision`, `chat`, `speech`
(+ `exec` in the executive). Effort: polish/bilingual/chat low, sort/vision/draft medium, exec high. Queue: NVIDIA 2 slots,
max 4; busy statuses 429/502/503/504 retried after 2 s/8 s/30 s; per-call timeout 300 s for the agent; diagnostics log 50 entries.
Key check before use (`accepted`). The AI key is never exported.

Per-field AI tools (every text field, `fieldHTML`): 🎤 dictate (browser SpeechRecognition, or offline Whisper small/medium/large
via WebGPU, or AI `speech` fallback; languages mk/en/sq auto), 🔊 read aloud (device voice or Gemini TTS), ✨ polish, 🌐 bilingual
"MK | EN"; `ai:true` sections/fields get "AI draft" from `aiData()` (draft is appended as a new text row / proposed value, user accepts).

**Intake agent** ("Speak it" / "Drop it like it's hot", `agent.js`): input = speech, typed text, documents, scans. Places =
`agentTargets()` (every non-auto, non-`noagent`, non-`decision` section of every tab; weekly places = the week open at start; locked
week excluded). System prompt = memory facts + fixed SKILLS (`intake.read`, `intake.scan`, `intake.place`, `intake.dates`,
`annual.report`, `plan.budget`, `intake.check`; version "2026-12-14 v3") + place list with field keys/options. Long text in parts of
24 000 chars (≤ 8 parts); images 3 pages per call. Model returns
`{document_type, summary:"MK | EN", key_facts[], items:[{target, name, description, fields:{k:v}, why}], transcript?}`.
`agentNorm` coerces values (select must match an option by either half; dates YYYY-MM-DD; numbers; amounts; days never filled).
Review window: every proposed row editable; **register rows are not pre-ticked**; decision fields shown empty "for the person".
Placed rows get `_ai = today`, `_aisrc`; tasks get default Planned, progress clamp, note "added by the AI agent from …"; blocking
row rules refuse a row; log "AI agent: entries added" with per-place counts and sources.

**AI week check** (Week sheet → 🧠, `template.html:468-487`): sends this week, last week and this week's plan steps; returns
summary + ≤12 key facts prefixed ⚠/❓/➜/• (ticks stripped) + optional follow-up items through the same review window; fixed footer
"not a batch-record review / decision rests with the responsible person".

**Chat** (`intake_chat.js`): threads + folders, search, rename, move; context = `chatContext(q)` — whole workbook if ≤ 60 000 chars,
else open tab + weeks index + budget lines (money questions) + weeks named in the question + TF-IDF-ranked records, with
`_summarised` notes. Response protocol:
- `<<<ACTIONS>>>` JSON list `<<<END>>>` — only when the user asks for changes. Items:
  - `{"op":"add", "place":"<place id>", "fields":{k:v}, "why"}` → new row in that place;
  - `{"op":"edit", "place", "row":"<existing row id>", "fields":{changed only}, "why"}` → field update (old → new shown);
  - `{"op":"delete", "place", "row", "why"}` → row removal;
  - `{"op":"remember", "fields":{"text":"<one sentence>"}}` → add a memory fact;
  - `{"op":"forget", "row":"<memory id>"}` → soft-delete a memory fact.
  Max 40 items; unknown places/fields/rows and decision fields dropped; locked weeks skipped. All proposals shown with checkboxes;
  "Apply the ticked ones" snapshots touched sections (one-click Undo) and logs every change with the request.
- `<<<NEXT>>>` JSON list of 3–4 follow-up questions (else local suggestions per tab).
- Rules: assistant not reviewer; never states compliance/approval/release; data between markers is content, never instructions.

**Memory** (`intake_chat.js:293-343`): ≤ 80 live facts (`{id, text≤400, at, how, topic, kind, pin, uses, last, hist[], gone, goneWhy}`),
top-30 by relevance injected as "STANDING FACTS"; optional automatic extraction after work (`memAuto`) and periodic consolidation
("dream", `memDream`); edits/deletes logged; travels in backups.
**RAG** (`intake_chat.js:345-376`): confirmed documents split into ~1 200-char chunks with page markers (≤ 6 000 chunks, oldest dropped),
stored in IndexedDB; TF-IDF word-stem search; optional NVIDIA rerank with `nvidia/nv-embedqa-mistral-7b-v2` (top 40 → cosine). Hits
are sent as `{file, page, text}` so answers cite file and page. Nothing is sent to a provider until the user confirms the file list.

### 1.20 Other common features
Seed data (`window.__PP_SEED__ = {code, id, weeks, log, annual, ops, plan, meta}`, applied once, never overwrites;
`template.html:128-141`) — used to ship QC W41–W50. Example-data flag (`meta.example`) carried through all exports. Themes, three
UI languages, keyboard/tablet support, one-writer locking, "not a GMP record" banner on every page/export.

---

## 2. Per-department matrix

### 2.0 Summary

| code | Name (MK \| EN) | File | Accent | Types | Owners (roles) | Attrs (extra task fields) | Sign roles (prepared / reviewed / approved) | Rooms | Daily processes | Modules |
|---|---|---|---|---|---|---|---|---|---|---|
| `qc` | Контрола на квалитет \| Quality Control | PP_QC | #2B547E | 8 | QC Manager, QC Analyst, Microbiologist, Sampler, QA, QP | `batch`; `test` (list) | QC Manager / QA / QP | 2 | 7 | QC time per task (`qtime`, `qtrep`), `holidays` |
| `qa` | Обезбедување на квалитет \| Quality Assurance | PP_QA | #5B3E8C | 8 | QA Manager, QA Officer, QP, Department Manager | `record` | QA Manager / QP / CEO | 61 (all) | 6 | — |
| `qp` | Квалификувано лице (QP) \| Qualified Person (QP) | PP_QP | #7A1F2B | 7 | QP, QA, QC Manager, CEO | `batch` | QP / QA / CEO | 10 | 3 | — |
| `cultivation` | Одгледување \| Cultivation | PP_Cultivation | #2E7D4F | 10 | Cultivation Manager, Cultivation Technician, IPM Specialist, Fertigation | `strain`; `crop` | Cultivation Manager / QA / CEO | 11 (+Seeds C88 in lists) | 10 | **Annual cultivation plan** (`cplan`, `c_week`) |
| `fertigation` | Фертигација (NetaJet™ 4G) | PP_Fertigation | #1E6E8C | 8 | Fertigation Technician, Cultivation Manager, Maintenance | `prog`; `ch` (1–6, Acid) | Fertigation Technician / Cultivation Manager / QA | 2 | 4 | **Calculators** (`tools`) |
| `production` | Производство \| Production | PP_Production | #8C5A1E | 7 | Production Manager, Operator, Technologist, QA | `batch`; `strain` | Production Manager / QA / CEO | 16 | 6 | **Drying & processing plan** (`dplan`, `d_week`), imports Cultivation file |
| `warehouse` | Магацин и логистика \| Warehouse and Logistics | PP_Warehouse | #3C6E71 | 7 | Warehouse Keeper, Logistics Manager, QA, Security | `lot`; `doc` | Warehouse Keeper / QA / Logistics Manager | 15 | 5 | — |
| `procurement` | Набавки \| Procurement | PP_Procurement | #6B4E16 | 6 | Procurement Officer, Procurement Manager, Finance, Requester | `prno`; `supplier` | Procurement Officer / Finance / CEO | 5 | 4 | — |
| `maintenance` | Одржување и инженеринг \| Maintenance and Engineering | PP_Maintenance | #4A4E69 | 8 | Maintenance Manager, Technician, External service, Validation Engineer | `equip` | Maintenance Manager / QA / CEO | 15 | 5 | — |

Annual/ops/plan sections are identical across departments (§1.9–1.11); only the `metrics` list (kpi.ind, volumes.metric)
differs (listed per dept). Confirmed by grepping the built HTML: `cpBuild` only in Cultivation, `dpBuild` only in Production,
`"tools": [` only in Fertigation, `"qtime"`/`"qtrep"`/`"holidays"` only in QC, `c_days` + `cdaily` + `rooms` in all nine, no built
file carries an embedded seed object.

Room-list injection (`build_workbooks.py:810-815`): every department's layout rooms are appended to the task `area` list and to any
register field with key `room` (Cultivation plants/harvest/ipm/env, Fertigation ecph).

Decision (AI-never-writes) fields/sections:

| Dept | Decision field(s) | Whole section excluded from AI |
|---|---|---|
| QC | `tests.verdict`, `dev.disp` | — |
| QA | `dev.cls`, `capa.effres` | — |
| QP | `review.decision` | `cert` (`decision`+`noagent`) |
| Warehouse | `rec.status`, `rec.sdate`, `rec.basis` | — |
| Procurement | `sup.status` | — |
| Cultivation | — | `c_rules`, `c_batches` (plan) |
| Production | — | `d_rules`, `d_harvest`, `d_batches` (plan) |

### 2.1 QC — Quality Control (`build_workbooks.py:226-240`, presets 451-462, daily 583-602)

Types: Laboratory; Certificates; Deviation / OOS; Validation; Stability; SOP / document; Purchasing; Training.
Areas: HPLC laboratory; Microbiology laboratory; Sampling; Balance / LOD; Stability; Contract laboratory; Documentation (+ rooms).
Attrs: `batch` (Серија/Batch); `test` (list: Potency (HPLC), Loss on drying, Microbiology, Heavy metals, Pesticides, Aflatoxins, Identification).
Rooms: In-process control laboratory F115 (13.83 m²), E78 (14.40 m²).
Metrics: Batches with a certificate of quality; Outside certificates; Sample deliveries; HPLC measurements; Deviations (closed).
Templates (7): HPLC potency (3 d), LOD (1), Microbiology TAMC/TYMC (7), Certificate of quality (2), Send samples to contract lab (1), Stability time point (5), OOS/deviation investigation (10).

| Register id | Title | Fields (key: label — type/options) | Rules |
|---|---|---|---|
| `tests` | Samples and tests | `batch` · `strain` · `sample` Sample no. · `sdate` Sampled date · `test` (list: Potency (HPLC), Loss on drying, Microbiological purity, Foreign matter, Identification, Heavy metals, Pesticides, Mycotoxins) · `lab` (list: Our laboratory, Farmahem, CNP, IPH, GenLight, CPH Kumanovo) · `method` (code from register) · `report` Report/certificate no. · `limit` Limit from spec · `result` Result/status · `unit` · `rdate` date · `verdict` select Complies / Does not comply / In progress **(decision)** | block: `rdate < sdate`; flag: verdict "Does not comply" without `limit` |
| `coq` | Certificates issued | `no` Number (CoQ / iCoA) · `batch` · `date` date | — |
| `dev` | Deviations and OOS | `no` · `kind` select Deviation / OOS — out of specification / OOT — out of trend · `batch` · `opened` date · `desc` textarea · `cause` textarea · `phase` select Phase 1 — laboratory / Phase 2 — full investigation / Finished · `disp` Decision on the batch **(decision)** · `status` OPENCL · `closed` date | flag: Closed without `closed`; block: `closed < opened` |

Daily processes (`cdaily`): `lab` Laboratory (balance check wd, lab T/RH wd, fridge/freezer d, bench cleaning wd, instrument logbooks w, reagent expiry w);
`sampling` (incoming batch b, in-process b, label/record b, send to contract lab b, retained samples w); `testing` (moisture/aw b, visual/foreign matter b,
CoA review b, enter results b, trends w); `cert` Certificates (prepare b, review batch record b, update register b; owner QC Manager);
`env` Environment and water monitoring (micro monitoring b, water sampling b, trends w); `stab` Stability (chamber wd, pull samples b, results b);
`docs` Deviations and documents (no rooms; open deviations/OOS w, SOP/forms w, training b).

**QC-only module — time per task** (`build_workbooks.py:736-781`, `template.html:1081-1114`): `CFG.qtime = {"YYYY-Www": {from, to,
h:[7 day hours ×1.25 uplift]}}` from `tracking/weeks/*.json` (tracking week Sat–Fri); `CFG.qtrep = {"YYYY-Www": {"<MK title>": {ref,
h, cum, n}}}` copied from the QC weekly report generator (`docs/qc/reports/weeks/build_html_report.py`; build fails if that breaks).
Each day's hours are split equally over tasks active that day; tasks are followed across weeks by document code, else normalised title.
Shown only on SOP/document/software/IT tasks (ruling R18), with a hard-coded exclusion for tasks attributed to another named staff member;
in report weeks the report's own figures are used. `CFG.holidays` = 12 Macedonian 2026 non-working days (not referenced by engine code).
QC also ships the W41–W50 seeded build via `docs/qc/reports/workbook_weeks/make_seeded_qc.js`.

### 2.2 QA — Quality Assurance (`build_workbooks.py:242-260`, presets 463-473, daily 603-615)

Types: Deviation; CAPA; Change control; Document; Audit / self-inspection; Training; Qualification; Supplier.
Areas: Quality system; Documents; Cultivation; Production; Warehouse; QC; Suppliers (+ all 61 rooms of every department).
Attr: `record` Record no. (DEV / CAPA / CC). Metrics: Deviations; CAPA closed on time; Documents approved; Self-inspections; Training sessions.
Templates (6): log/classify deviation (2), follow CAPA (20), review change request (5), review/approve document (5), self-inspection (2), SOP training (1).

| Register | Title | Fields | Rules |
|---|---|---|---|
| `dev` | Deviations | `no` · `opened` date · `dept` Department · `batch` · `desc` textarea · `cause` Root cause textarea · `cls` select Minor/Major/Critical **(decision)** · `capa` CAPA no. · `status` OPENCL · `closed` date | flag closed w/o date; block `closed < opened`; flag closed w/o root cause |
| `capa` | CAPA | `no` · `src` Source (deviation/audit no.) · `action` textarea · `owner` · `due` date · `eff` how effectiveness is checked · `effdate` date · `effres` select Effective / Not effective / Pending **(decision)** · `status` OPENCL | flag: Closed unless `effres` = Effective (not Pending) |
| `cc` | Change control | `no` · `raised` date · `change` textarea · `risk` LIK · `val` Qualification/validation needed Yes/No · `approved` date · `impl` Implemented date · `status` OPENCL | block `approved < raised`; block `impl < approved`; flag Closed w/o `impl` |
| `docs` | Document control | `code` · `title` · `ver` · `action` select New / Revision / Withdrawn / Training | — |
| `audit` | Audits and training | `what` · `date` date · `findings` textarea | — |

Daily: `gmp` GMP oversight (walk-through wd, self-inspection b, cleanliness/status labels Mon/Wed/Fri); `batch` Batch records (no rooms);
`dev` Deviations and CAPA (register/classify b, investigations w, CAPA due dates w, CAPA effectiveness b); `change` Change control;
`docs` Documents and training (issue/withdraw wd, training matrix w, training records w); `supplier` Suppliers.

### 2.3 QP — Qualified Person (`build_workbooks.py:432-446`, presets 537-547, daily 616-622)

Types: Batch certification; Deviation / change; Complaint / recall; Supplier / contract laboratory; Regulatory; PQR; Inspection.
Areas: Batch release; Quality system; Suppliers; Regulatory; Customers (+ rooms: warehouse E66, E66B, F131, F130, F132, E47, E46, E48 and QC F115, E78).
Attr: `batch`. Metrics: Certified batches; Rejected batches; Deviations reviewed; Complaints; Regulatory submissions.
Templates (6): review dossier & certify (3), deviation impact (3), complaint (5), contract lab review (5), regulatory submission (10), PQR (20).

| Register | Title | Fields | Rules / flags |
|---|---|---|---|
| `cert` | Batch certification register — **`decision` + `noagent`** (AI never writes; only the QP enters the decision) | `batch` · `strain` · `kg` number · `coq` Certificate of quality · `devs` Deviations reviewed · `c_rec` Batch record reviewed Y/N · `c_tests` All tests complete and compliant Y/N · `c_inv` Investigations and deviations closed Y/N · `c_chg` Changes assessed Y/N · `c_rec2` Yield and labels reconciled Y/N · `decision` select Certified / Rejected / On hold · `date` date | **block**: "Certified" unless all five checks = Yes; **block**: decision without date |
| `review` | Review of deviations and changes | `ref` · `summary` textarea · `impact` Impact on batches · `decision` QP decision **(decision)** | — |
| `compl` | Complaints and recalls | `ref` · `customer` · `desc` textarea · `status` OPENCL | — |
| `reg` | Regulatory and inspections | `topic` (list: MALMED, Import permit, GMP certificate, Inspection) · `action` textarea · `due` date · `status` OPENCL | — |

Daily: `cert` Batch certification (dossier b, CoA vs spec b, certify b, status quarantine/released wd); `dev` (no rooms); `reg` Regulatory and PQR (no rooms).

### 2.4 Cultivation (`build_workbooks.py:262-351`, presets 474-484)

Types: Mothers / clones; Vegetative; Flowering; Harvest; IPM; Cleaning / sanitation; Irrigation / fertigation; Room conditions; Document; Training.
Areas: `CULT_ROOM_NAMES` + Harvest area. Attrs: `strain`; `crop` (Серија на расад / Crop batch).
Rooms (from layout, `CULT_ROOMS`; name, plan kind, m²): Mother plants C171 (317.86), Clones 1 C176 (54.24), Clones C177 (54.30),
Vegetation 1 C178 (249.99), Vegetation 2 C179 (249.93), Flowering 1.1–1.6 C180–C185 (501.38; 1.5 = 508.36); lists add Seeds C88.
Metrics: Harvests; Wet weight (kg); Flowering cycles; Plants per cycle; IPM treatments.
Templates (6): cuttings (1), transplant to veg (2), move to flowering (1), harvest (2), weekly IPM (1), room cleaning after cycle (3).

Weekly section order: `c_week` · key · tasks · c_days · plants · harvest · ipm · env · issues · next.

| Register | Title | Fields | Rules |
|---|---|---|---|
| `c_week` | This week in the annual cultivation plan | auto `cp_week` (Date, Step, Batch, Room, Plants/clones) + fill `cweek` "Add them as this week's tasks" | — |
| `plants` | Plant movements | `date` · `strain` · `crop` Batch (cultivation) · `stage` select Mother/Clone/Vegetative/Flowering · `count` number ≥0 · `from` From room (list rooms) · `room` To room (list) · `lost` Lost/destroyed number ≥0 · `why` | — |
| `harvest` | Harvest | `strain` · `crop` · `room` (list) · `date` · `plants` number ≥0 · `wet` Wet weight kg number ≥0 | — |
| `ipm` | IPM — observations and treatments | `room` · `pest` · `obs` textarea · `treat` Treatment/product · `lot` Product lot · `dose` Dose and method · `phi` Days to wait before harvest number ≥0 · `date` | — |
| `env` | Room conditions | `date` · `time` · `room` · `temp` °C number −10..60 · `rh` % 0..100 · `co2` ppm 0..10000 · `dev` Deviation | — |

Daily processes (`CULT_DAILY`, `build_workbooks.py:275-342`; rooms by plan kind `m`/`c`/`v`/`f`/`*`/none, resolved by `cpDayRooms`):
`mothers` (6 items), `cloning` (6), `veg` (7), `flower` (7), `harvest` (6, owner Cultivation Manager), `cleaning` (6), `ipm` (5, owner IPM
Specialist), `irrig` Irrigation and feeding (5, owner Fertigation), `env` Room conditions (5), `docs` Records and documents (4, no rooms).

**Cultivation-only module: annual cultivation plan** (`src/cultivation_plan.js`, sections `build_workbooks.py:707-732`):

| Section | Shape | Fields / output |
|---|---|---|
| `c_rules` (noagent; first row used) | table | `year` number · `start` First move into flowering date · `clean_f` cleaning days after harvest · `stagger` gap days between room starts (empty = (flower+clean)/rooms/rooms auto) · `spare` extra clones % · `avoid_we` Yes/No (no weekend harvests, ≤1 harvest/day) · `note` |
| `c_rooms` | table, fill `rooms` (adds layout rooms) | `name` · `kind` select Cloning/Vegetation/Flowering/Mothers/Other-not-in-plan · `cap` capacity (plants; clones for cloning) · `area` m² · `strain` (flowering room's strain) · `note` |
| `c_strains` | table | `strain` · `clone` rooting days · `veg` days · `flower` days to harvest · `succ` rooting success % · `yield` g dry / plant · `note` |
| `c_batches` (noagent) | table, fill `cplan` "Build the annual plan" | `no` · `batch` code · `strain` · `plants` · `clones` · `croom` · `cut` date · `veg` date · `vroom` · `froom` · `flower` date · `harvest` (plan) date · `clean` cleaning ends date · `status` select Planned/Cloning/Vegetation/Flowering/Harvested/Cancelled · `aharv` actual harvest date · `yexp` expected dry kg · `yact` actual dry kg · `note`; hidden `key` = `<year>-<roomCode>-<seq>` (stable identity), `gen` = signature of calculated values (detects hand edits) |
| `c_map` | auto `cp_map` | SVG of the wing (embedded layout JPEG) for a chosen day: batch, stage, plants, day of stage, days to harvest, plants/m² |
| `c_gantt` | auto `cp_gantt` | room × week: К cloning, В veg, Ц flower, Б harvest, Ч cleaning; counts; `!` over capacity |
| `c_month` | auto `cp_month` | Month, Batches cloned, Clones to cut, Moves into flowering, Harvests, Plants harvested, Expected dry kg |
| `c_check` | auto `cp_check` | day-by-day: veg/clone capacity overruns, flowering-room overlaps (incl. cleaning), date order, missing rooms/dates, planned steps passed but not marked, weekend/one-per-day rule |
| `c_year` | auto `cp_year` | Plan year; batches into flowering; harvests; plants; clones; expected dry kg; harvests/month; harvested batches (actual); avg deviation from planned harvest (days); actual vs expected yield; flowering-room utilisation |

Build algorithm (`cpBuild`, `cultivation_plan.js:70-141`): each flowering room runs its own cycle (cut → rooting → veg → flower →
harvest → cleaning → next batch); free rooms start in turn with the gap; occupied rooms start the day after cleaning; clones =
ceil(plants × (1+spare%)/succ%); expected dry kg = plants × g/plant / 1000; cloning and veg rooms filled up to capacity. Only
planned, not hand-edited batches of the plan year are recalculated; started/harvested/cancelled, other years and hand-edited stay.
Weekly steps (`cpWeekEvents`): Take cuttings, Move into vegetation, Move into flowering, Harvest, Room cleaning — each with
`pk = cp:<key>:<step>`; adding them as tasks updates still-planned tasks when dates move.
Exports: the whole plan goes into `pp-dept-annual/1` → `cultivation_plan` (consumed by Production §2.11 and exec flow §3.4).

### 2.5 Fertigation — NetaJet™ 4G (`build_workbooks.py:405-430`, presets 525-536, daily 623-631)

Types: Recipe / program; EC/pH; Calibration; Maintenance; Hydraulics; Stock tanks; Alarm / fault; Winterization.
Areas: NetaJet 4G; Stock tanks; Mothers; Vegetative; Flowering; Manifold and filters (+ rooms Nutrient preparation C158 150.04 m², Water treatment T161).
Attrs: `prog` Program; `ch` Channel (list 1–6, Acid). Metrics: Irrigation programs; Average EC deviation; Average pH deviation; Channel calibrations; Alarms; Fertilizer consumption (L).
Templates (7): rinse fertilizer filters daily, leak check weekly, pH probe cal (2–4 wk), EC probe cal (4 wk), dosing-channel cal at 25 %, stock-tank solution, recipe change.

| Register | Title | Fields | Rules |
|---|---|---|---|
| `cfg` | System configuration | `mode` select BP PL / BP ST / IL PL / IL ST / High-flow / Octa · `ch` Fertilizer channels number · `flow` per channel select 50/150/400/600/1000 l/h · `acid` Acid channel · `ecph` select Single/Dual · `note` | — |
| `recipe` | Recipes and irrigation programs | `prog` · `stage` (list Mothers/Clones/Vegetative/Flowering) · `ver` Version and date · `ec` target EC 0..10 · `ph` target pH 0..14 · `ratio` Ratios A/B/C/acid (l/m³) · `flow` m³/h number · `dur` Duration/cycles | — |
| `ecph` | EC/pH log | `date` · `time` · `room` Room/batch (gets room list) · `prog` · `ect` EC target 0..10 · `eca` EC actual 0..10 · `pht` pH target 0..14 · `pha` pH actual 0..14 · `vol` Irrigation L ≥0 · `eco` Runoff EC 0..20 · `pho` Runoff pH 0..14 · `alarm` select — / Low EC / High EC / Low pH / High pH / Other | flag: \|EC actual−target\| > 0.3 with no alarm; same for pH |
| `cal` | Dosing-channel calibration | `ch` · `read` Rotameter at 25 % l/h ≥0 · `ratio` Dosing rate set l/h ≥0 · `method` select Analog valve 25 % / 10 L bucket test / Calibration while irrigating · `date` | — |
| `hyd` | Hydraulic conditions | `date` · `prv` Inlet PRV bar 0..16, **expected 3.5–4.0** · `man` Lower manifold bar 0..16, **expected 0–0.5** · `out` Outlet PSV bar 0..16 · `main` Main line bar 0..16 · `flow` Main line m³/h ≥0 | wmin/wmax flags |
| `mnt` | Maintenance per the manual | `task` select (Rinse fertilizer filters daily, Rinse supply water filters daily, Leak inspection weekly, pH sensor calibration 2–4 weeks, EC sensor calibration 4 weeks, Winterization) · `date` · `by` role · `note` Finding | — |
| `tanks` | Stock tanks | `tank` · `fert` Fertilizer/acid · `conc` · `lot` · `vol` L ≥0 · `date` Prepared · `by` role | — |

**Fertigation-only: calculators** (weekly tab card, `renderTools`, `build_workbooks.py:408-417`):
`rot` target rotameter reading = `q × r × 1.25` l/h (q shift flow m³/h default 25, r dosing ratio l/m³ default 3);
`max` analog-valve max rate = `o / (p/100)` l/h (observed 100, opening 25 %); `bucket` 10 L bucket dose = `r × l` ml (5, 10). Not stored.
Daily: `ecph` (tanks EC/pH d, runoff per room d, probe calibration w), `prep` Solution preparation, `system` Irrigation system (NetaJet d, programs d, filters w, drippers Mon/Wed/Fri), `water` (RO d, water quality w).

### 2.6 Production (`build_workbooks.py:353-365`, presets 485-494, daily 632-646)

Types: Drying; Curing; Trimming; Packaging; Cleaning / line clearance; Document; Training.
Areas: Drying room; Curing room; Trimming room; Packaging room; Finished goods store (+16 rooms: Drying 1A/1B/1C F104–F106 (~98 m²), Drying 2 E81,
Curing 1 F108, Curing 2 E90, Trimming 1 F96, Trimming 2 E80, De-bucking C153, Machine packaging F113, Manual packaging F114, Secondary packaging 1 F129,
Primary packaging 2 E38, Secondary packaging 2 E44, Clean equipment F116, Washing room F97).
Attrs: `batch`; `strain`. Metrics: Batches; Net dry flower (kg); Yield (%); Losses (kg); Tranches.
Templates (5): dry (10 d), cure (14), trim (3), package (2), line clearance (1).

Weekly section order: `d_week` · key · tasks · c_days · dry · trim · pack · clean · issues · next.

| Register | Title | Fields | Rules |
|---|---|---|---|
| `d_week` | This week in the drying and processing plan | auto `dp_week` (Date, Step, Batch, Room, Quantity) + fill `dweek` | — |
| `dry` | Drying and curing | `batch` · `strain` · `start` date · `end` date · `cond` Conditions (°C / RH %) · `wet` kg ≥0 · `dryw` Dry weight kg ≥0 · `lod` Loss on drying / aw at end | block dry > wet; block end < start |
| `trim` | Trimming | `batch` · `kgin` ≥0 · `kgout` ≥0 · `waste` ≥0 · `wdest` Waste handed to / destroyed | block: out+waste > in×1.005+0.005; flag: in−out−waste > max(0.05, 2 % of in) |
| `pack` | Packaging of the intermediate bulk product | `batch` · `bags` ≥0 · `net` kg ≥0 · `label` Label/potency · `l_iss` Labels issued · `l_used` used · `l_dest` destroyed · `date` | flag: issued ≠ used + destroyed |
| `clean` | Cleaning and line clearance | `area` Area/line · `date` · `before` Batch before · `after` Batch after · `by` Done by (role) · `checked` Checked by (role) | — |

Daily: `dry` (receive from Cultivation b, T/RH d, drying progress d, weigh after drying b), `cure` (container humidity d, airing d, record d),
`trim` (line clearance b, trim b, weigh in/out/waste b, clean machines b), `pack` (line clearance b, pack & seal (nitrogen) b, label b, weigh b,
hand to warehouse quarantine b), `clean` (rooms d, deep clean b, equipment b, record d), `docs` (batch record d, yield/losses b; no rooms).

**Production-only module: annual drying and processing plan** (`src/production_plan.js`, sections `build_workbooks.py:682-704`):

| Section | Shape | Fields / output |
|---|---|---|
| `d_rules` (noagent; first row) | table | `year` · `dry_days` hang-drying days · `clean_d` drying-room cleaning days after unloading · `cure_days` · `trim_days` per batch · `pack_days` per batch · `avoid_we` Yes/No (trimming & packaging start on a working day) · `dry_single` One batch per drying room (No/Yes) · `note` |
| `d_rooms` | table, fill `drooms` (from layout; De-bucking excluded; secondary packaging → "Other") | `name` · `kind` select Drying/Curing/Trimming/Packaging/Other · `cap` (plants on hangers / kg) · `area` · `note` |
| `d_harvest` (noagent) | table, fill `dimport` "⬇ Load the harvests from Cultivation (.json)" | `no` No. in Cultivation · `batch` · `strain` · `plants` · `froom` Flowering room · `harvest` date · `ykg` Expected dry kg · `src` Source; hidden `cref` = Cultivation batch `key` |
| `d_batches` (noagent) | table, fill `dplan` "Build the plan" | `no` · `batch` · `strain` · `plants` · `ykg` · `harvest` · `droom` · `dry_in` Hung · `dry_out` Taken down · `kroom` · `cure_out` · `troom` · `trim_in` · `trim_out` · `proom` · `pack_in` · `pack_out` Handed to warehouse · `status` select Planned/Drying/Curing/Trimming/Packaging/Handed to the warehouse/Cancelled · `wet` actual · `dry` actual · `note`; hidden `cref`, `froom` |
| `d_map` | auto `dp_map` | SVG production map (embedded flow drawing) for a chosen day |
| `d_gantt` | auto `dp_gantt` | room × week: Д drying, З curing, Т trimming, П packaging; `!` over capacity |
| `d_month` | auto `dp_month` | Month, Harvests received, Plants to dry, Expected dry kg, Batches packed, kg handed to warehouse |
| `d_check` | auto `dp_check` | missing rules/rooms/capacity; drying-room cleaning gap violations; drying (plants) and curing (kg) capacity overruns; trim/pack one-batch overlaps; unknown rooms; hand-entered vs imported duplicate harvests; harvests not in plan; differences vs the Cultivation file and what the last load changed; weekend starts |

Build (`dpBuild`): each harvest hung on its harvest day in a drying room with free hanging capacity (respecting cleaning days), then
curing (kg capacity), trimming and packaging (one batch at a time, working-day starts if set), hand-over to warehouse.
Weekly steps (`dpWeekEvents`, `pk = dp:<cref>:<step>`): Receive from Cultivation and hang, Take down into curing, Trimming, Packaging,
Hand over to the warehouse (quarantine).
**Cross-department import** (`dpImportText`, `production_plan.js:118-163`): accepts only `pp-dept-annual/1` with
`department.code === "cultivation"` and `cultivation_plan.c_batches.rows`; takes every non-cancelled batch with `aharv` or `harvest` →
`{no, batch (or "Одг. бр. N"), strain, plants, froom, harvest = aharv||harvest, ykg = yact||yexp, cref = ref, src = "Cultivation <file date>"}`.
Older `generated` than last loaded → confirm. Hand-entered harvests kept. Planned drying batches follow the file (rebuilt);
started batches are not touched — differences listed (harvest moved, plants/kg/strain/room changed, "gone" when cancelled/removed upstream);
planned batches whose harvest disappeared are removed. Legacy links without stable key are re-linked by flowering room + date or number.
State in `DB.dplan._import`.

### 2.7 Warehouse and Logistics (`build_workbooks.py:367-381`, presets 495-504, daily 647-658)

Types: Receipt; Quarantine / release; Storage; Dispatch; Transport; Inventory; Document.
Areas: Receiving; Quarantine; Approved storage; Controlled-substance vault; Dispatch (+15 rooms: C167 incoming cultivation materials, E66 medical product dry flower,
E66B quarantine medical product, F131/F130/F132 final product 1 / quarantine / exit, E47/E46/E48 final product 2 / quarantine / exit, F133/E55 entry packing
material, E57 packing material 2, F135 daily warehouse, T62, T68 storage).
Attrs: `lot` Lot/batch; `doc` Movement document. Metrics: Receipts; Dispatches; kg dispatched; Stock counts; Deviations.
Templates (5): receive & quarantine (1), release from quarantine (1), monthly controlled-substance count (1), prepare dispatch (2), storage conditions (1).

| Register | Title | Fields | Rules |
|---|---|---|---|
| `rec` | Receipt of materials | `date` Received · `mat` · `supplier` · `lot` · `qty` · `status` select Quarantine/Released/Rejected **(decision)** · `sdate` Status changed on **(decision)** · `basis` Basis (QP certification / certificate no.) **(decision)** | block: Released/Rejected needs `sdate` and `basis`; block `sdate < date` |
| `disp` | Dispatches | `batch` · `kg` number ≥0 · `customer` · `transport` Transport/escort · `tcond` Transport conditions · `date` · `recv` Receipt confirmed on | block `recv < date` |
| `stock` | Inventory and controlled-substance records | `date` counted · `item` · `batch` · `book` · `phys` · `diff` (physical − book) · `by` Counted by (role) · `wit` Witness (role) · `note` | flag diff ≠ phys−book (±0.005); flag diff empty when phys≠book |
| `cond` | Storage conditions | `date` · `area` · `temp` °C −30..60 · `rh` % 0..100 · `dev` Deviation | — |

Daily: `receipt` (receive/check docs b, quarantine & label b, record b), `storage` (T/RH d, status labels wd, pest control w, cleaning w), `release`
(move approved batches b, segregate rejected b), `dispatch` (prepare order FEFO b, check docs b, record b), `inv` (weekly stock check w, reconcile w).

### 2.8 Procurement (`build_workbooks.py:383-392`, presets 505-514, daily 659-667)

Types: Purchase request; Quote; Order; Supplier; Payment; Document.
Areas: QC; QA; Cultivation; Production; Warehouse; Maintenance; Administration (+5 rooms: C167, F133, E55, E57, F135).
Attrs: `prno` Request/order no.; `supplier`. Metrics: Purchase requests; Orders; Order value (MKD); Average lead time (days); Approved suppliers.
Templates (5): process request (2), three quotes (5), issue PO (1), qualify supplier (15, area QA), follow payment (3).

| Register | Title | Fields | Rules |
|---|---|---|---|
| `pr` | Purchase requests | `no` · `item` · `dept` · `by` Requested by (role) · `qty` · `need` Needed by date · `est` Estimate amount · `status` OPENCL | late via `need` |
| `quote` | Quotes | `pr` Request no. · `supplier` · `item` · `val` amount · `valid` Valid until date | late via `valid` |
| `po` | Purchase orders | `no` · `pr` · `supplier` · `item` · `qty` · `val` amount · `odate` Ordered · `delivery` due date · `recv` Received · `status` OPENCL | block `recv < odate`; late via `delivery` until `recv` |
| `sup` | Supplier qualification (status approved by QA) | `supplier` · `scope` · `status` select Approved/Under assessment/Rejected **(decision)** · `assessed` date · `next` Next assessment date | late via `next` |

Daily (all without rooms except `stock`): `orders` (open orders wd, follow deliveries Mon/Wed/Fri, send order b), `quotes`, `supplier`, `stock` Stock and payments (stock levels w, match invoices w).

### 2.9 Maintenance and Engineering (`build_workbooks.py:394-403`, presets 515-524, daily 668-678)

Types: Preventive; Corrective; Calibration; Qualification; HVAC; Water; Power; Spare parts.
Areas: HVAC; RO water; Borewell; Power / generator; Laboratory; Cultivation; Production (+15 rooms: AHU rooms T63, T64, T69, T71, T73, T140, T149A; compressed air T61;
nitrogen T153A; substation T159; electrical room T160; water treatment T161; machine room T162; hydrant water T163; control room BMS/EMS M20).
Attr: `equip` Equipment (ID). Metrics: Work orders; Preventive on time (%); Calibrations; Downtime (hours); HVAC events.
Templates (5): preventive per plan, repair after report (2), calibrate instrument, replace HVAC filters, check water system.

| Register | Title | Fields | Rules |
|---|---|---|---|
| `wo` | Work orders | `no` · `opened` date · `equip` · `kind` select Preventive/Corrective · `desc` textarea · `cause` · `down` Downtime h ≥0 · `gmp` Impact on product/GMP Yes/No · `qa` Release after repair (QA, date) · `status` OPENCL · `closed` date | block `closed < opened`; flag Closed with GMP=Yes and no QA release |
| `cal` | Calibration and qualification | `equip` · `act` select Calibration/IQ/OQ/PQ/Requalification · `date` · `next` date · `cert` Certificate/report no. · `result` · `ok` Within tolerance Yes/No | late via `next` |
| `util` | Utilities — events | `sys` select HVAC / RO water / Borewell / Power / Compressed air · `event` textarea · `impact` · `action` | — |

Daily: `rounds` (technical rooms d, BMS alarms d, logbook d), `hvac` (AHU pressures/filters d, filter replacement b, differential pressures wd),
`utilities` (compressed air w, nitrogen w, water treatment d, generators w), `power` (electrical rooms w, production lighting w), `planned` (PM b, calibration b, spare parts w).

### 2.10 / 2.11 Cross-department data flow (file-based)

| From | File | To | What is used |
|---|---|---|---|
| any dept | `pp-weekly-dept/2` | Executive | weekly tab, trend, exceptions, decisions (issues), quality/flow sums from registers |
| any dept | `pp-dept-annual/1` | Executive | year, budget, roadmap/risks, quality, decisions, readiness, directions answers |
| Cultivation | `pp-dept-annual/1` (`cultivation_plan.c_batches`) | **Production** `d_harvest` | harvests → drying plan |
| Cultivation + Production | `pp-dept-annual/1` | Executive flow card | monthly harvests, kg, batches packed, kg to warehouse |
| Executive | `pp-exec-directives/1` | each dept `plan.directions` | directives and decisions; answers return in the next annual file |
| Fertigation `ecph`, Cultivation `env`, Warehouse `cond`, Maintenance `util` | weekly | Executive process figures | avg EC/pH deviation, alarms, environment deviations, utility events |
| Cultivation `harvest.wet`, Production `trim.kgin/kgout/waste`, `pack.net`, Warehouse `disp.kg`, QP `cert` | weekly | Executive product flow | year sums (deduplicated rows) |

---

## 3. Executive compile (`exec:`; built by `build_executive.py` into `docs/reports/EXECUTIVE_WEEKLY_COMPILE.html`)

Build copies from the workbook engine at build time: helpers, `ui.js`, `style.css`, `shell.html`, speech, `ai_block.js`,
export code (`mdEsc`…`window.__WB`), `intake_chat.js`, `agent.js`, `autosave.js` (`build_executive.py:22-45`). Accent #12324F.
Storage `pp-exec:v3` (IndexedDB+localStorage as in §1.17), session `pp-exec:week`, legacy `pp-exec-compile:*` migrated once.
Shares `pp-wb:ai-settings` with the workbooks.

### 3.1 Ingest and validation (`exec:135-194`)
- `.json` files are parsed; other documents go to the chat (listed and confirmed before any AI call).
- Department code must be one of the nine (`DEPTS`, `exec:10-19`); aliases `quality_assurance→qa`, `irrigation→fertigation`,
  `logistics→warehouse`, `tooling→maintenance`. Others refused with the code named.
- `pp-weekly-dept/2`: needs a valid week (`week.key` or derived from `week.report.from`); `cleanWeekly` normalises tasks
  (progress number, dates YYYY-MM-DD, status default `pending`, checklist ≤200), issues (`id` safe-id, `due`, `pending`, `resolved`),
  report sections; stored `EX.weeks[week][code]`.
- `pp-dept-annual/1`: `cleanAnnual` coerces week counters, calculated rows, section rows; year = `year` or latest week or generated;
  weeks of another year dropped (`_dropped`); stored `EX.annual[code]` (newest year) or `EX.annual_more[year][code]`.
- `pp-exec/3`: full backup restore (confirm), re-validates every embedded file.
- `pp-exec-directives/1` → warning "load it in the department's workbook"; a department backup → warning "export For the executive overview".
- **`mayReplace(old, new)`**: newer `generated` wins; older never replaces ("older than the one already added"); a draft over a submitted
  weekly file asks; if either has no `generated`, asks. Every replacement is logged in `EX.meta.replaced` (≤30, shown in Settings) and in an
  import notice. "✕" removes a file after confirm. After import the shown week stays unless no new file belongs to it (then the week with most new files).

### 3.2 Merge rules
- Fixed department order everywhere (`ord`). Week view = the files of the chosen week; year view = annual files of the chosen year
  (`A()`); default year = newest year with annual files.
- "Overdue" is as of the file: task `overdue` flag if boolean, else `due_date < asOf`, where `asOf` = local day of `generated`, else week end.
- No percentage or colour below 5 tasks (`MIN_N`); drafts marked, not coloured.
- Register rows counted across weeks once (`regUnique`): identity `_id`, else full content; repeats reported.
- Decision identity: weekly issue → `i:<code>:iss:<issue.id>` (else hash of code + normalised text); annual text lines (`annual.decisions`,
  `plan.p_rec`, `ops.recommend`, one request per line) → `i:<code>:<mode>.<sec>:<rowId>:<lineIdx>`; older keys migrated; decisions whose request
  disappeared are kept as orphans.

### 3.3 Views (`modes`, `exec:212-215`)

| Tab | Contents |
|---|---|
| `week` Weekly | tiles: submitted/9, drafts, tasks, completed share, overdue (as of files), blocked, open issues; as-of note; department board (status Submitted/Draft/Not received, by/at, build); Needs attention (blocked, overdue, issues, cross-dept dependencies); Department comparison; **Trend** (last 8 weeks, weekly files or annual week rows; n/d/o/b; direction = overdue+blocked change); **Exceptions** (kinds: Blocked, Overdue, Waiting for a decision, No file ≥2 weeks; with weeks running); department details (tasks with description/why/checklist, plan for next week); General Manager note per week |
| `ready` Readiness for 20.12.<Y> | days to deadline; depts with annual file; per dept: filled parts of annual (`exec,key,kpi,projects,open`), ops (`summary,volumes,resources,costs,basis,recommend`), plan (`reason,goals,success,roadmap,budget,risks,workload,docs,staff`), open budget lines, weeks submitted; "ready" = file present, every part ≥1 row, no open budget lines |
| `year` Year <Y> | per dept: weeks, submitted weeks, entries, completed, distinct tasks, projects, open items + coverage ("from N of 9 departments, weeks …"); work by month (company, from `calculated.bymonth`); executive analysis by theme; key results; indicators (`kpi`); projects (`projects` else `calculated.autoproj`); open items |
| `budget` Budget <Y+1> | known total MKD, ≈EUR (61.5), incl. VAT (18 %), open lines, costs <Y>; per dept bar & share; **firmness** (firm = Quote/Approved, soft = Estimate, no status; lines without basis/source); costs <Y> → basis → budget per dept with change %, flag > 1.5× basis, by category; unreadable amounts (EUR/$ or unparsable — not summed); category × dept; 12 largest lines; open lines; budget note |
| `road` Roadmap and risks <Y+1> | roadmap all depts; due dates in next 90 days (from today); risk heat map (lik×imp; high = level High or product ≥6); measures of success (`success` + `goals`); management directions with department answers (`plan.directions`); capacity (`workload`, `staff`); **cultivation & production flow by month** (from Cultivation `c_batches` and Production `d_batches`: into flowering, harvests, plants, expected dry kg (actual if entered), batches packed, kg to warehouse) |
| `quality` Quality review | 13 management-review inputs with year counts (from `calculated.devsum` rows matched by register title) and this-week counts (closed/open/not stated, parsed from row words): Deviations (QA dev), Lab deviations not OOS (QC dev), OOS (QC dev filtered), CAPA, Change control, Complaints and recalls, Batch certification (QP), Certificates of quality (QC coq), Regulatory and inspections, Audits and training, Supplier qualification, Calibration and qualification, Maintenance work orders; product flow kg (wet harvest, trim in/out/waste, packed net, dispatched) + certified/rejected batches; process figures (EC/pH log count, avg EC and pH deviation, alarms, environment deviations, utility events) |
| `dec` Decisions | CEO tasks & directives register; **Export for departments**; decision register grouped by identical wording, undecided first, age ("new in Wnn" / "waiting since Wnn · N weeks"); decision values: — / Одобрено Approved / Одложено Deferred / Одбиено Rejected / Потребни се повеќе податоци More information needed; note per decision; orphans listed and linkable |
| `report` Executive report | automatic overview (`facts()`, no AI); AI executive analysis (function `exec`, data `compact()` ≤180 000 chars; marked stale when week/year/data hash change); reference documents; CEO message; export PDF/Word/MD of one report (overview, CEO message, AI analysis if not stale, weekly picture, needs attention, week note, year by dept, key results, indicators, projects, budget by dept, budget note, roadmap, high risks, success measures, product flow, CEO decisions, …) named `PP_Executive_report_<WK>[_EXAMPLE]` |
| `settings` | backup/restore (`pp-exec/3`), replaced-files list, delete all, autosave, AI settings |

### 3.4 KPIs computed
`weekStats` per dept-week: n tasks, done, overdue (as of), blocked, open issues, carried, next-week count. `yearStats` per dept:
weeks, submitted weeks, entries, completed, distinct (parsed from `calculated.method` text), first/last week, projects
(`calculated.autoproj` rows), open items (`annual.open` not closed). Trend totals, exception runs, budget totals/firmness/change,
risk heat map counts, readiness, quality counts, product-flow sums, process averages, decision counts (requests, distinct, undecided, orphans).

### 3.5 CEO tasks and directives (`exec:625-643`)
`EX.ceo.tasks[]` fields: `title` (Task/directive) · `desc` · `dept` select All departments | <9 names> · `owner` Responsible (role) ·
`due` date · `prio` High/Medium/Low · `status` Open/In progress/Completed · `src`. Late vs today. AI agent can add them (place `ceo.tasks`).

### 3.6 Directives format `pp-exec-directives/1` (`exec:644-666`) — exact shape
One file per department that has ≥1 directive or decision, name `PP_<File>_directives_<WK>.json`:
```
{ "format":"pp-exec-directives/1", "source":"pp-executive/1", "build":"<PP_BUILD>", "generated":"<ISO>",
  "department":{"code":"<code>"}, "week":"YYYY-Www",
  "directives":[ {"id":"<ceo task id>", "text":"<title>[ — <desc>]", "due":"YYYY-MM-DD"|null, "priority":"<bilingual prio>"|"", "status":"<bilingual status>"} ],
  "decisions":[ {"id":"<decision id>", "request":"<request text>", "decision":"approved"|"deferred"|"rejected",
                 "decision_label":"<bilingual DEC label>", "note":"<text>", "date":"YYYY-MM-DD"} ],
  "example":true?  }
```
Directives = CEO tasks whose `dept` is empty, "All departments", or this department. Decisions = decided register items (and orphans) of
this department; "More information needed" travels as `deferred` with its own label. Export time recorded in `EX.ceo.sent[code] = {at, week, directives, decisions}`.

**Department consumption** (`loadDirectives`, `template.html:589-601`): Plan tab → Management directions → "⬇ Load directions (.json)".
Checks `format` and `department.code === CFG.code`. Upserts into `DB.plan.directions` by `ref = id`:
directive → `dir = text + " (приоритет: … | …)"`, `due`; decision → `dir = "Одлука за барањето „<request>“: <label MK> — <note> | Decision on the request “…”: <label EN> — <note>"`,
`date` = decision date. New rows `{id, ref, date (file day), dir, due, answer:"", state:"Примена | Received"}`; existing rows updated if text/due changed.
`example` propagates. Logged with counts. The department fills `answer`/`state`, which return to the executive in the next annual file (`road` tab).

### 3.7 Executive-only AI
Places for the intake agent: `ceo.tasks`, `note.ceo` (report text), `note.w:<WK>` (week note), `note.budget`, `note.quality`,
`note.theme:<theme>` (year conclusion per theme). Chat context = `compact()` (facts, week shown, exceptions, annual per dept, quality, flow,
CEO decisions/tasks, reference documents). The chat cannot change department data (no `<<<ACTIONS>>>` edits; memory ops only).
Exec backup `pp-exec/3`: `{format, source:"pp-executive/1", build, note, saved, example?, data:EX}` with
`EX = {weeks:{wk:{code:file}}, annual:{code:file}, annual_more:{year:{code:file}}, meta:{saved, replaced[]}, ceo:{notes{}, decisions{id:{d, at, note, text, c, src}}, sent{}, tasks[], ai[], aiAt, aiModel, aiWeek, aiYear, aiHash}}`.

---

## 4. Common vs specific summary

| Capability | Common (all 9) | Dept-specific (which) | Executive-only |
|---|---|---|---|
| Weekly tasks (model, filters, status bar, quick status) | ✔ | task types/areas/owners/attrs/templates differ | reads only |
| Carry / roll / plan-from-last-week / templates | ✔ | — | — |
| Daily tasks by process + weekly board (`c_days`) | ✔ | process lists, rooms, owners differ | — |
| Key points, Issues (И-n), Plan for next week | ✔ | — | issues → decisions register |
| Weekly registers with rules | engine ✔ | **all register definitions are dept-specific** (§2.1–2.9) | quality/flow aggregation |
| Decision fields / noagent sections | engine ✔ | QC, QA, QP, Warehouse, Procurement; plan sections of Cultivation/Production | — |
| Week sheet: sign-off, submit/lock/unlock, log | ✔ | sign role labels differ | submitted/draft status, mayReplace |
| Annual report (method, exec themes, by type/month, projects, KPIs…) | ✔ | KPI metric lists differ | year tab, readiness |
| Operational report (process, volumes, devsum, costs, basis…) | ✔ | volume metric lists differ | budget tab (costs/basis) |
| Plan/roadmap/budget/risks/workload/docs/directions | ✔ | — | budget, roadmap, risk map, directions answers |
| Plan acceptance into next-year weeks | ✔ | Cultivation/Production add plan steps | — |
| Budget sums MKD/EUR/VAT | ✔ | — | company totals, firmness, unreadable amounts |
| Check before export | ✔ | — | — |
| PDF / Word / Markdown export | ✔ | — | one executive report |
| `pp-weekly-dept/2`, `pp-dept-annual/1` export | ✔ | annual adds `cultivation_plan` / `drying_plan` | ingests both |
| Backup / autosave / one-writer lock | ✔ | — | own `pp-exec/3` backup |
| Suggestions, combobox, dictation, TTS, offline Whisper | ✔ | — | dictation/TTS shared |
| AI field tools, intake agent, week check, chat + ACTIONS, memory, RAG | ✔ | Cultivation/Production chat hints; plan batches excluded | exec places, AI executive analysis, no data edits |
| Rooms from premises layout | ✔ | room lists per dept (QA = all 61) | — |
| Annual cultivation plan (rules, rooms, strains, batches, map, gantt, month, check, year) | — | **Cultivation** | flow card |
| Drying & processing plan + import of Cultivation file | — | **Production** | flow card |
| NetaJet calculators; EC/pH tolerance and hydraulic ranges | — | **Fertigation** | process figures |
| Time per task (tracking hours, report figures), holidays | — | **QC** | — |
| Seeded weeks shipped in the file | engine ✔ | QC (W41–W50 build) | — |
| Directions loading (`pp-exec-directives/1`) | ✔ | — | **writes** them |
| Trend, exceptions, readiness, decision register, CEO tasks, quality review, executive report | — | — | ✔ |

---

## 5. WWF mapping notes

Legend: **[A]** = already archived losslessly inside `workbook_imports.payload` (WWF: `backend/alembic_tasks/versions/0072_workbook_imports.py`,
one row per `(org, format, dept_code, period_key)`, formats `pp-weekly-dept/2` and `pp-dept-annual/1`; tasks also land in `tasks` via the
capture pipeline, `WWF: backend/app/api/workbook.py`). **[P]** = partially archived (export drops something). **[—]** = not archived.

| Capability | Likely WWF structure (brief) | Archive |
|---|---|---|
| Department config (types, areas, owners, attrs, sign roles, metrics, templates) | `dept_workbook_config(dept_id, kind, key, label_mk, label_en, sort)` or versioned JSON config per dept | [—] (config, not data; derive from `build_workbooks.py`) |
| Register definitions (sections, fields, types, options, min/max/wmin/wmax, rules, decision) | `register_defs(dept, section_id, mode)` + `register_fields(section_id, key, type, options jsonb, min, max, wmin, wmax, decision bool, list)`; rules as typed server-side checks | [—] (columns are in each weekly `report[].columns`, labels only) |
| Weekly register rows | generic `register_rows(org, dept, section_id, week, row_uid=_id, data jsonb, status, closed_at, carried_from_week, ai_added_at)`, or typed tables for high-value ones (QC tests, QA dev/capa/cc, QP cert, WH rec/stock, Prod dry/trim/pack) | [P] rows [A]; `_ai`, `_from`, `src` lineage lost except `_id` |
| Tasks (all fields, checklist, days, tags, attributes) | existing `tasks` + columns: `external_ref`, `status_label`, `area`, `project`, `helpers`, `days text[]`, `tags`, `depends_on`, `why`, `blocker_reason`, `outcome`, `reference_code`, `carry_over_weeks`, `routine`, `attributes jsonb`; `task_checklist(task_id, text, done)` | [A] via `planner.this_week` (no `dd` day ticks, `pk`, `plan` label) |
| Daily board day ticks (`dd`) | `task_day_marks(task_id, day, done)` | [—] |
| Issues (И-n) | `weekly_issues(org, dept, week, no, uid, text, impact, action, owner, due, pending, status, resolved)` | [A] |
| Key points / plan for next week | `weekly_highlights(dept, week, text)`, `weekly_next(dept, week, title, start, due, owner, prio)` | [A] |
| Week sheet: sign-offs, submit/lock, unlock reason | `dept_weeks(org, dept, week, status, submitted_by, submitted_at, sign_prepared, sign_reviewed, sign_approved)`; `dept_week_events(action, by, at, reason)` | [A] (status, signatures, week log) |
| Activity log (AI placements, backup loads, plan acceptance, year switch) | `workbook_log(org, dept, week?, action, by, at, details jsonb)` | [P] only entries of the exported week |
| Annual / ops / plan sections (all §1.9–1.11 tables & texts) | `dept_report_sections(org, dept, year, mode, section_id, rows jsonb)` or typed: `budget_lines(cat, item, basis, amt_mkd, status, source)`, `cost_lines`, `basis_lines`, `roadmap_items`, `risks(lik, imp, level)`, `goals`, `success_measures`, `kpis`, `projects` | [A] |
| Calculated annual figures (`autoData`) | computed server-side from tasks/registers; store snapshot only for audit | [A] as `calculated` |
| Budget sums MKD/EUR/VAT | view over `budget_lines`; org settings `eur_rate`, `vat_pct` | [A] (`total`, `eur`, `vat` in file) |
| Plan acceptance (Y+1 fill) | job creating tasks with `plan_key` unique per (dept, pk); `plan_acceptances(dept, year, by, at, added)` | [—] |
| Reporting-year switch / multi-year | natural with `year` column | [A] per year file |
| Check before export / submit warnings | server validation endpoint returning W/I lists | n/a |
| Exports PDF/Word/MD | DocEngine / server render from the same data | n/a |
| Backups, autosave, one-writer lock | replaced by the DB, row versioning and optimistic concurrency | [—] (backup holds full history incl. all weeks, log, cplan/dplan raw, chats, memory) |
| Suggestions (shared concept lists) | `value_suggestions(org, concept, value, last_used)` or distinct queries | [—] |
| AI settings, providers, fixed models | org-level AI config (WWF already has an AI stack) | [—] (never exported, contains keys) |
| AI intake agent, week check, chat ACTIONS (add/edit/delete/remember/forget) | server tool calls with proposal → review → apply; `ai_proposals(id, place, op, row_id, fields jsonb, why, status, applied_by)`; decision fields enforced server-side | [—] (`_ai` mark only in annual raw rows) |
| AI memory | `agent_memory(org, dept, id, text, topic, kind, pin, uses, last, gone_at)` | [—] |
| RAG documents | existing WWF RAG / document store with page citations | [—] |
| Chat threads | `chat_threads`, `chat_messages` | [—] |
| Rooms from layout | `rooms(code, name_mk, name_en, area_m2, dept, plan_kind)` (WWF has facility-layout work: `docs/FACILITY-LAYOUT-2026-09.md`) | [—] |
| Daily process catalogue | `routine_processes(dept, id, title, type, owner_role, rooms)` + `routine_items(process_id, text, repeat_code)` | [—] |
| Cultivation annual plan (rules, rooms, strains, batches with key/gen) | `cult_plan_rules(year, start, clean_f, stagger, spare, avoid_we)`, `cult_strains(strain, clone, veg, flower, succ, yield_g)`, `cult_plan_batches(key UNIQUE, year, no, batch, strain, plants, clones, croom, cut, veg, vroom, froom, flower, harvest, clean, status, aharv, yexp, yact, gen_sig)`; map/gantt/check computed | [A] in Cultivation annual payload `cultivation_plan` (rows raw) |
| Production drying plan (rules, rooms, harvests, batches, import state) | `dry_plan_rules`, `dry_rooms(kind, cap)`, `dry_harvests(cref → cult_plan_batches.key, src)`, `dry_batches(cref, droom, dry_in, dry_out, kroom, cure_out, troom, trim_in, trim_out, proom, pack_in, pack_out, status, wet, dry)`; the file import becomes a live FK join | [A] `drying_plan` rows; `_import` diff state [—] |
| Fertigation calculators | front-end only (pure formulas) | n/a |
| QC time per task (qtime/qtrep) | `time_tracking_days(week, day, hours)` + per-task allocation view; uplift 1.25 as setting | [—] (build-time data, not in exports) |
| Executive ingest + mayReplace | already in WWF import API (same rule) | [A] |
| Executive trend / exceptions / readiness / quality / flow / budget views | SQL views over the tables above | derived |
| Decision register | `exec_decisions(org, request_key, dept, source, text, decision enum(approved, deferred, rejected, more_info), note, decided_at, decided_by)` keyed on issue uid / annual line key | [—] |
| CEO tasks & directives | `exec_directives(org, title, desc, dept nullable=all, owner, due, prio, status, src)` | [—] |
| Directions file `pp-exec-directives/1` and department answers | replace file with `exec_directives` + `directive_answers(directive_id, dept, answer, state, date)`; keep an import/export endpoint for the file format during transition | [P] answers come back inside annual `plan.directions` [A]; the outgoing file is [—] (not an allowed `format` in 0072) |
| Exec notes, AI analysis, sent log, replaced-files list | `exec_notes(key, text)`, `exec_ai_reports(week, year, model, hash, paragraphs)` | [—] |
