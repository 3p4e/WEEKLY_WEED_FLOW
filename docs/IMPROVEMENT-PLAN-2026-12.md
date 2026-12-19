# Whole-application review and improvement plan

Written 2026-12-19 at the owner's request: step back, look at Weekly Weed Flow as
one product, say whether the approach is appropriate, modern and professional, and
give a step-by-step plan for the backend, the frontend, the interface and the
user's daily ease of use.

**Basis of the review.** The code on `main` at `ef4957b`, the three test suites, and
the walkthrough of 498 screens as 15 roles (`web/e2e/audit-roles.cjs`). It is not a
pixel-level design critique of every screen.

## 1. Verdict

The foundations are professional and in places better than usual for this kind of
system. The application has grown by addition, and it no longer behaves as one
product. The approach is right for a regulated facility; what needs work is
consolidation, the user's daily flow, and operations.

## 2. What is sound

| Area | Why it is right |
|---|---|
| Data integrity | Per-organisation isolation is enforced in the database (forced row-level security), every change is audit-logged by triggers, sign-off is authenticated in three steps. This is the standard GMP records need. |
| Schema discipline | 79 migrations on the tasks database; CI checks that the schema file equals the migrations and rehearses them on real data. |
| Testing | 827 frontend tests, 69 backend test files, a real-browser suite. |
| Workbook model | Configurable sections and registers per department replaced fixed forms. It is the correct abstraction. |
| AI use | The assistant proposes, a person applies, and it can be undone. |

## 3. Where the approach is weak

Measured on the code, 2026-12-19.

1. **Two places for the same record.** The department registers repeat records
   that WWF modules already hold (table in §5). A person cannot tell which one is
   the truth, and the two drift.
2. **Too many destinations.** About 50 screens in six modules, organised by
   feature and not by "what must I do today".
3. **A frontend without a component layer.** 25,000 lines of plain JavaScript in
   70 script tags with no build step; HTML is assembled as strings in 171 places.
   Every screen re-invents its table, form and dialog. This is the root of the
   visual inconsistency, and it slows every change.
4. **Inconsistent interaction.** 31 native browser alert / confirm boxes next to
   custom dialogs and toasts; several skins and decorative effects that a records
   system does not need.
5. **Thin accessibility.** 35 accessibility attributes in the whole frontend.
6. **An uneven backend.** 315 endpoints, some in files of 1,000 to 1,700 lines;
   little paging on lists, few typed response contracts, no rate limiting, no
   error tracking.
7. **No notification backbone.** Sign-offs and decisions wait for people, and the
   application mostly relies on them opening the right screen.
8. **Operations.** Production is down because its database containers are gone.
   One VM, manual deploys and a watchdog are not enough for a system of record.

## 4. The plan

Order: stages 1 and 2 remove risk, stage 3 is what people will feel most, stages
4 to 6 make everything after them cheaper.

### Stage 1 — Make it safe to depend on

**On hold by the owner (2026-12-19): production is not to be restored now.**

1. Restore production from backup and prove a full restore end to end.
2. A scheduled restore test, so a backup is proven usable every week.
3. Error tracking and uptime alerts that reach a person.
4. Deploy as one command with automatic rollback; default branch to `main`.

### Stage 2 — One source of truth (started, see §5)

5. Decide per record type which side owns it.
6. Make the other side a read-only view of the owner; remove the second entry.
7. Close the gaps: the two staff sign-off lines, the room maps, test accounts for
   all nine departments.

### Stage 3 — Organise around the person's day

8. One home screen per role: what is due, what waits for my signature, what is
   blocked, this week's report status.
9. Notifications (in the app first, then e-mail) for sign-off requests, decisions
   and overdue items.
10. Cut the rail to what each role uses weekly; the rest behind search.
11. The weekly cycle as one guided flow — fill, review, sign, lock — with a
    visible progress bar.

### Stage 4 — One design system

12. Tokens and about ten shared components: table, form field, dialog, toast,
    empty state, status badge, page header.
13. Every native alert / confirm replaced by the shared dialog.
14. One light and one dark theme; decorative effects off the work screens.
15. Accessibility pass: keyboard, focus, labels, contrast.
16. Mobile first for floor roles: large targets, offline entry that syncs later,
    scanning of batch codes.

### Stage 5 — Frontend engineering

17. A build step and modules, without a rewrite.
18. Screens onto the shared components one module at a time, registers and
    sign-off first.
19. Typed API calls generated from the backend contract.

### Stage 6 — Backend engineering

20. The largest files split into a service layer under thin endpoints.
21. Typed responses, paging on every list, one error shape.
22. Rate limiting on login and the AI endpoints; a background job queue for
    reports and imports.

### Quality of life — cheap, high value, any time

- Autosave with a visible "saved" state in registers.
- Copy last week's rows forward.
- Keyboard entry in tables and paste from Excel.
- Saved filters.
- Inline validation in place of errors after submit.
- One export to PDF and Excel everywhere.

## 5. Stage 2 — the ownership map

**Rule proposed:** the module that records the event when it happens owns the
record; the weekly register is the report of it and is filled from the module.
Where no module exists, the register is the record.

The first version of this review said CAPA and deviations exist twice. That was
wrong: the QC LIMS holds OOS investigations only. CAPA, deviations, change control
and audits exist only in the QA register, so there is nothing to reconcile there.

| Register section | Module that also holds it | Owner | State |
|---|---|---|---|
| Cultivation · Harvest | `harvests` (Cultivation → Harvest) | module | **linked** |
| Cultivation · IPM | `ipm_applications` | module | **linked**; the product lot is the department's |
| Cultivation · Plant movements | `plant_phase_events` (create, move, cull, destroy) | module | **linked**; the room a move came from is the department's |
| Fertigation · EC/pH log | `irrigation_events` | module | **linked**; targets, time of day and alarm are the department's |
| Production · Drying and curing | `harvests` (every lot drying in the week) | module | **linked**; conditions and loss on drying are the department's |
| QC · Samples and tests | `qc_results` on certificates that are not voided | module | **linked**; the strain is the department's |
| QC · Deviations and OOS | `qc_oos_records` | module, for OOS / OOT | **linked**; a plain deviation is still typed in the register |
| QC · Certificates issued | `qc_coq` (approved) | module | **linked** |
| QP · Batch certification | none — `certificates.py` states the Annex 16 release decision is separate from the certificates | register | **not linked, on purpose**: the register is the record of the QP's decision |
| Production · Cleaning and line clearance | none — decontamination cycles and corridor cleanings record a different thing | register | **not linked, on purpose** |
| Fertigation · Recipes, stock tanks | none | register | nothing to do |
| QA · Deviations, CAPA, change control, audits | none | register | nothing to do |
| Warehouse, Procurement, Maintenance registers | none | register | nothing to do |

Two of the six sections first listed as "to do" turned out not to be
duplicates when their modules were read, and are left as registers. If a line
clearance or a QP release record should live in a module, that is new
functionality and an owner decision, not a link.

**Owner decision still open:** whether a plain (non-OOS) deviation should get a
module of its own or stay a register row. Until decided it stays a register row.

### What "linked" means (built 2026-12-19)

- `POST /registers/{dept}/{week}/fill/system[/{section}]` writes one register row
  per owning record of the week, found again by `row_ref = sys:<kind>:<id>`, with
  `source = 'system'` (tasks migration 0079). `GET /registers/links` lists the
  linked sections; the register page gets them in `links`.
- On a mirrored row the module owns the fields it supplies (`FIELDS` in
  `linked.py`): a change to them in the register is not taken, and the row cannot
  be deleted there (409). The fields the module does not record stay the
  department's to fill on that row and survive every refresh. The assistant
  leaves mirrored rows alone.
- Rows typed by hand or imported from a workbook file are not touched, so a
  department that has not moved its entry to the module loses nothing.
- A record that leaves the week takes its mirrored row with it. A second refresh
  changes nothing.
- The week is the report week, Saturday to Friday, on the facility calendar.
- An OOS investigation appears in every week it was open in, so "carry last
  week's open rows" skips mirrored rows.
- A locked week refuses the refresh: it is the submitted record.
- In the interface a linked section shows "Refresh from the system", names the
  owning module, and marks mirrored rows ⛓; the record's fields are text, the
  department's fields stay inputs.

### Checks

- `backend/tests/test_linked.py` (3 tests) covers all eight links end to end:
  read from the module, the record's fields not changeable, the department's
  fields kept across a refresh, idempotent, correction follows, removal, typed
  rows stay, the carry skips, a voided certificate's results leave.
- 44 backend tests across linked, registers, assistant, plans, workbook import
  and the executive loop pass; 827 frontend tests pass; `schema.tasks.sql` equals
  the migrations.
- Not run locally for this change: the full backend suite and the real-browser
  suite (CI runs both).
- Second-opinion reviews by `qwen/qwen4-35b-a3b`, two rounds. Kept as designed,
  with the reason: (1) a row that already carries a `sys:` reference but another
  source is taken over by the refresh — it can only be an old carried copy;
  (2) an edit replaces the whole row's data — that is the existing contract of
  `PATCH /registers/rows/{id}` for every row, and the page always sends the whole
  row.

### Next in stage 2

1. Done 2026-12-19: a register week refreshes its linked sections when it is
   opened (once per department and week per visit; the page is read again only
   if something changed). The button stays for a forced refresh.
2. Once a department works from the module only, hide "Add row" on its linked
   sections.
3. The gaps of step 7: the two staff sign-off lines, the room maps, test accounts
   for all nine departments.

## 6. Stage 3 — organise around the person's day (started 2026-12-19)

**Two corrections to §3 first.** Weakness 7 said there is no notification
backbone. There is one: a per-user inbox with reasons, an unread count and a
digest (`app/api/notifications.py`, `app/notify.py`), and signing a report line
already notifies whoever may sign the next (`signoffs._notify_next`), as do
executive decisions and directives. What is missing is narrower: a channel
outside the app (e-mail), and a notification when a report is reopened. And
step 10 (cut the rail) was largely done on 2026-12-17 (PR #59); a further cut
needs to know what people actually open, which the application does not record.

### Built

- **`GET /me/week`** (`app/api/myweek.py`): one answer for "what is mine this
  week" — my open tasks that are overdue, blocked or due today (any week), the
  reports waiting for a line I may sign, and my department's report of the week
  as steps: fill the registers, prepared, reviewed, approved, with who signed
  and which is next. Before the report is compiled the steps show the lines to
  come. It only reads; an operator gets the task counts only.
- **"This week" on My Day** (`web/gf/myday-view.js`): the counts are buttons to
  the screen that owns them; the report is four steps with the next one marked,
  the name of who signed, and one action — open the registers, sign your line,
  or who is awaited. It shows the Friday 14:00 deadline. With nothing to show it
  stays out of the way.
- `/me` is routed to the backend in `web/nginx.conf`, the e2e nginx config and
  the service worker's network-first list.

### Checks

- `backend/tests/test_myweek.py` (manager, signer, operator, unauthenticated),
  three new frontend tests, one new real-browser test (a QC manager goes from My
  Day to the registers, and the linked sections refresh without a click).
- Frontend 830 pass; real-browser suite 21 pass, 1 skipped on purpose; backend
  25 tests across my week, linked, sign-off and registers pass.
- Not run locally: the full backend suite.
- Second-opinion review of `myweek.py` by `qwen/qwen4-35b-a3b`: no findings.

### Built next (same day)

- **The panel on the department home and the executive overview.** One renderer
  (`GF.WWF.weekPanel` in `myday-view.js`) serves all three screens, so they
  cannot drift apart.
- **For executives** `GET /me/week` adds `executive`: how many of the reporting
  departments have submitted and how many reports are approved, which
  departments have not submitted (never compiled or still a draft), and how many
  open requests of the year have no decision. The panel shows these with a
  button to the decisions and one to the executive report. Managers do not get
  this block.
- **A notification when a report is reopened** (`signoffs._notify_reopened`, verb
  `report_reopened`): everyone whose signature was set aside and whoever
  prepares the report is told, with the reason. The inbox has the text in both
  languages and a filter label.
- Checks: `test_myweek.py` extended (executive block, a request to decide, the
  reopen notification reaching the preparer); 15 backend tests across my week,
  sign-off and the executive loop; 831 frontend tests; real-browser suite 21
  passed, 1 skipped on purpose. Not run locally: the full backend suite.
- Second-opinion review by `qwen/qwen4-35b-a3b`: one finding, not reachable — it
  feared an empty list of sign-off lines in the notification, but the reopen
  answers 409 for such a document before anything is changed.

### Late reports (same day)

- **The rule** (`app/reportscan.py`): a report is late when Friday 14:00,
  facility time, has passed and it is not submitted (its first line signed).
  `due_week()` gives the report week whose deadline passed most recently — this
  week from Friday 14:00, the week before until then.
- **The panel**: a manager sees "This week's report is late" in red from Friday
  14:00, and from Saturday "Last week's report was not submitted" with a button
  to the report, until it is submitted. An executive sees the late departments
  in red, named with the week.
- **One notification per department and week** (verb `report_late`): whoever
  prepares the department's report is told. The scheduler calls the scan on
  every tick (half-hourly), so it arrives within the half hour; the scan checks
  the events it already wrote, so a restart or a read inbox never repeats it.
- Only departments that report are scanned: weekly register sections and three
  sign-off lines. An organisation that does not use the registers gets nothing.
- A department that has never reported shows "last week not submitted" in its
  first week. That is true, and it stops with the first submitted report.
- Checks: a new backend test stands on the Friday at 13:59 and at 14:00 (panel
  flags, the executive list, 8 managers told once, none on the second run, the
  submitted department not told); a new frontend test; 832 frontend tests; 24
  backend tests across my week, the scheduler helpers, sign-off, executive loop
  and linked. Not run for this change: the real-browser suite and the full
  backend suite. The scheduler hook itself is exercised only by reading: there
  is no running scheduler here.
- Second-opinion review by `qwen/qwen4-35b-a3b`: one finding, wrong — it guessed
  `report_window` returns a Monday; it returns (Saturday, Friday), and the
  boundary cases are asserted in the test.

### Next in stage 3

1. E-mail as a second channel — needs a mail server and an owner decision on
   which events deserve an e-mail.
2. Record which screens each role opens (counts only, no content), so the next
   cut of the rail is made on evidence.
