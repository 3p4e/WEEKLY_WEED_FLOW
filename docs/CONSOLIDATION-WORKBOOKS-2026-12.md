# Consolidating the department workbooks into Weekly Weed Flow

**Date:** 17.12.2026 · **Branch:** `claude/weekly-read-flow-setup-yft7if`
**Inputs:** the CoA_TRACK handover (`docs/HANDOVER_QC_Platform_2026-12-17.md`, PR #57) and
the built department workbooks it imports (`imports/coa_track/html/`, engine build
`2026.12.12-1`). The workbook *source* (`3p4e/CoA_TRACK`) was not reachable from this
session; everything below is read from the built HTML, whose engine code is inlined, and
from this repository.

## 1. Direction (owner, 17.12.2026)

Weekly Weed Flow (WWF / GrowFlow) is the **helping tool that tracks and organises the tasks
and activities of every department at Purely Plant**. The QMS-creation add-ons
(`qms-creator/`, the QMS document routes) and the QC LIMS add-ons (`/qc/*` products,
specifications, certificates, CoQ, potency) are **outside that purpose** and are not
extended by this work. They are not deleted here either: removing them is a separate,
destructive step that needs its own go-ahead (see §7, decision D5).

The department workbooks are where the planning and reporting workflow has moved on since
WWF was last developed. This document is the map for bringing that workflow into WWF and
for retiring the WWF parts it has overtaken.

As CoA_TRACK ruling **R24** requires for every in-house tool, WWF remains **in testing, a
help tool, outside the QMS, not validated**.

## 2. The workbook pipeline, as built

One engine, nine departments, everything in the browser:

1. **Per-department configuration** (`CFG`): `code`, bilingual `name`, and four section
   lists, `weekly[]`, `annual[]`, `ops[]` and `plan[]`. Each section is
   `{id, t:"MK | EN", kind, task, auto, sum, fields:[{k, t, type, opts}]}`. The engine is
   identical for every department; only these definitions differ. For example, QC weekly
   is `key, tasks, c_days, tests, coq, dev, issues, next`, while Cultivation adds
   `plants, harvest, ipm, env`.
2. **Weekly plan/report** for an ISO week (`2026-W50`). Each week holds the section rows,
   an issue counter, **three typed signatures** (prepared / reviewed / approved), and a
   lock. Tasks carry `status, prio, type, area, project, start, end, progress, days,
   owner, helpers, ref, deps, tags, check[], blocker, outcome, why, notes`, plus
   **carry-over** (`carried`, `src`, `rolls`). Effort is tracked as **progress % and days
   worked; there are no hours**.
3. **Annual 2026**, **Operational 2026**, and **Plan/Roadmap/Budget 2027** tabs. Each is
   sectioned the same way, with automatic calculations (by type, by month, Gantt, budget
   totals in MKD and EUR at 61.5, VAT 18 %). Cultivation also has an annual cultivation
   plan and Production an annual drying plan. **Plan acceptance** fills next year's weeks
   with the planned items.
4. **Export** to the executive:
   - `pp-weekly-dept/2`: one department-week, with tasks normalised by `cleanT` to the
     WWF status enum and an `external_ref` of `pp-wb:<code>:<id>`.
   - `pp-dept-annual/1`: one department-year.
5. **Executive overview** (`EXECUTIVE_WEEKLY_COMPILE.html`):
   - Merges those files per department-week. An older file never replaces a newer one,
     and a draft never silently replaces a submitted file.
   - Writes **directives / decisions** (`pp-exec-directives/1`) back to the departments,
     which upsert them into their plan.
6. **Assistant ("Blaze")**:
   - Chat over the open page that proposes `<<<ACTIONS>>>` (add, edit or delete rows).
     The user confirms each action before it is applied.
   - Memory, local BM25 document search, file ingest, and Whisper speech-to-text.
   - Every provider is called **from the browser with the user's own key**.

**Rulings carried by the workbooks** that bind WWF too:

- **R14:** ISO week Mon→Sun, Europe/Skopje; the report window runs Saturday→Friday and
  the report is submitted Friday by 14:00.
- **R20:** software and IT work is aggregated into one task, listed last.
- **R22:** document codes come only from the register.
- **R24 / R25:** status labelling, and "in-house" is kept untranslated.
- **R12:** people are named by role.

## 3. Mapping onto WWF

| Workbook | WWF today | Fit |
|---|---|---|
| Task rows (`cleanT`) | `tasks` + `POST /capture/import` (`wwf-capture/v2`) | **Direct.** Same status enum, same `external_ref` idea, `reference_code`, `week_start`, `due_date`, `outcome`, `blocker_reason`. Priority `normal`→`medium`, `helpers`→assignees, `check[]`→subtasks. |
| Department set (9) | `departments` (cultivation, cloning, nursery, irrigation, production, qc, quality_assurance, logistics, security, tooling) | **Partly.** fertigation≈irrigation, warehouse≈logistics, maintenance≈tooling, qa≈quality_assurance. **QP and Procurement have no WWF department.** Security has no workbook. |
| Weekly sections / registers (tests, CoQ, dev, issues, harvest, IPM, …) | `weekly_documents.content.template_sections` (fixed `_TEMPLATE_REGISTRY` fields, filled by hand) | **Gap.** WWF has fixed form fields; the workbooks have configurable *row registers* per department. |
| Issues register (`no, impact, action, owner, due, status`) | none (only `blocker_reason` on a task) | **Gap.** |
| Three signatures (prepared/reviewed/approved) | single `lock` by one user | **Gap.** WWF is stronger on identity (authenticated lock), weaker on the three-step sign-off. |
| Carry-over of unfinished tasks | plan = open tasks with `week_start ≤ thu` | **Equivalent in effect.** WWF never copies a task, which is better than the workbook's `src` copies. |
| Annual / Operational / Plan-Roadmap-Budget | none | **Gap.** The largest one. |
| Executive merge + directives back | `execreport-view.js` + `GET /reports/documents/status` (read-only roll-up) | **Partly.** No directives/decisions channel back to departments. |
| Assistant: proposals the user confirms | Letta-backed AI sections, approved before lock | **Partly.** WWF keys stay server-side (better); no row-level "propose → confirm" actions yet. |
| Browser storage, JSON files moved by hand | Postgres with RLS, audit log | WWF is the system of record; the workbook files must be **imported**, not lost. |

## 4. WWF features the workbooks have overtaken (outdated)

1. **Week window.** `weekwindow.fri_thu()` builds documents on a **Friday→Thursday**
   window. R14 sets the ISO week (Mon→Sun) with a Saturday→Friday report window and a
   Friday 14:00 submission. Every weekly document, the Thursday 14:00 snapshot job
   (`backend/scripts/weekly_snapshot.py`) and the plan window are affected.
2. **Department set.** WWF's codes predate the nine workbook departments. QP and
   Procurement are missing; Fertigation, Warehouse and Maintenance go by other codes.
3. **Fixed template sections.** `_TEMPLATE_REGISTRY` (`documents.py`) hard-codes one GMP
   grid per department, with empty fields filled by hand. The workbooks replaced this with
   a configurable section and register model per department. It is the same idea, and the
   workbook version is the one in use.
4. **Hours as the effort measure.** The weekly document's `ribbon`, `per_sop` hours and
   overtime/night metrics, and `/reports/weekly`'s per-person hours bands, are built on
   `work_sessions`. The workbooks measure **progress % and days**, and WWF's own analytics
   already went hour-free. Hours stay as optional data but stop being the headline (D3).
5. **Single-user lock as the sign-off.** It is superseded by prepared / reviewed /
   approved, with WWF keeping authenticated users rather than typed names.
6. **Executive view without a return channel.** Directives and decisions now flow back
   from the executive to the departments.
7. **Priority scale.** Workbooks use high / normal / low; WWF uses
   low / medium / high / critical. The import maps normal→medium. Keeping `critical` is
   harmless.

## 5. Phased plan

Each phase is shippable on its own and keeps the app working. Phases 2 onward change the
data model and need the owner decisions in §7 first.

- **Phase 1: Import bridge (this branch, no owner decision needed).**
  - `POST /workbook/import` accepts the `pp-weekly-dept/2` and `pp-dept-annual/1` files
    the workbooks already export.
  - Tasks go through the existing capture pipeline, with the same validation, department
    scoping, idempotency and forward-only status.
  - Every file is also archived whole in `workbook_imports`, so registers, signatures,
    issues and annual/budget data are kept losslessly until their own tables exist.
  - The executive's replacement rules are kept: an older `generated` is refused, and a
    draft does not replace a submitted file without `force`.
  - `GET /workbook/imports` and `GET /workbook/imports/{id}` read the archive back.
- **Phase 2: Department model and week model (done on this branch).**
  - **D1.** `app/workbook_departments.py` is the one catalogue of the nine workbook
    departments, mapped to WWF codes. WWF keeps its codes; `qp` and `procurement` are
    new. Migration 0073 adds those two to every org that already has departments
    (idempotent, RLS-scoped per org). `GET /workbook/departments` shows the catalogue
    against the org's departments. `POST /workbook/departments/sync` (ADMIN, idempotent)
    creates whatever is missing; `?align_names=true` also sets the workbook display
    names. The demo org seeds both new departments.
  - **D2.** `weekwindow.report_window()` is the R14 Saturday→Friday window, numbered by
    the ISO week of its Mon–Fri. It replaces `fri_thu()` in the live report, the
    compiled document, the status board and the snapshot job. Compiles write the R14
    Saturday. Reads of a week also accept the retired Fri→Thu Friday, so documents
    compiled before R14 stay readable; an R14 document of the same week wins. The
    snapshot scheduler still fires Thursday 14:00, the day before the Friday 14:00
    submission, so the AI drafts are ready in time.
  - The workbooks themselves export `week.report` as Mon→Sun of the ISO week
    (`mgmtJSON`: `d(0)`..`d(6)`), not R14's Sat→Fri. Both carry the same ISO week key,
    so imports line up; the workbooks' label is the one that disagrees with R14.
- **Phase 3: Configurable sections and registers (done on this branch).** The workbooks
  are the reference; WWF takes their definitions as they ship.
  - **Catalogue.** `backend/scripts/import_workbook_catalogue.py` reads the `CFG` each
    built workbook embeds and writes `backend/app/data/workbook_sections.json`: all nine
    departments, every section of every mode (weekly, annual, ops, plan, and the
    Cultivation/Production plans), with fields, options, limits, help text, numbering,
    sums, row rules, decision marks, rooms, roles, sign roles and daily processes. AI
    provider/relay settings are left out. Re-run it when the workbooks change.
  - **`department_sections`** (migration 0074) is each org's editable copy, seeded by
    `POST /registers/sections/sync` (ADMIN, idempotent). Catalogue sections are
    refreshed on re-sync; a section an admin edits is left alone; a section the
    catalogue drops is deactivated, never deleted.
  - **`register_rows`** (migration 0074) holds the rows per department and period (ISO
    week, or year for the year modes), keyed by the workbook's `pp-wb:` row id for
    imported rows and a uuid for rows entered in WWF. RLS, audit trigger, demo wipe.
  - **API.** `GET /registers/sections`, `GET /registers/{department}/{period}`,
    `POST/PATCH/DELETE /registers/rows`. Rows typed in WWF are checked against the
    definition: known fields, select options, real dates, numbers within their limits
    (decimal comma accepted). The workbook's row rules are JavaScript expressions; they
    stay in the definition for the UI and are not evaluated on the server. A week whose
    department report is locked is read-only (409).
  - **Import.** A weekly workbook file now also fills the registers, the key points,
    the issues and next week's plan lines. A re-import replaces what the workbook owns
    for that week and keeps rows entered in WWF. `POST /registers/backfill` (ADMIN)
    replays every file archived in `workbook_imports` before Phase 3.
  - **Documents.** Compiled documents carry `registers` (content version 3) for the ISO
    week of the report window, and the PDF/HTML exports print them. For a department
    with registers, the old fixed grid (`_TEMPLATE_REGISTRY`) is dropped.
  - **Web.** A new **Registers** view (managers and executives) edits a department's
    week section by section, in the workbook's field types and in the reader's
    language, marks decision fields (⚖ — a person decides, the assistant never fills
    them), and goes read-only when the week is locked. The document view shows the
    registers; the Import view accepts a workbook export file directly.
  - The full feature inventory, department by department and for the executive page,
    is `docs/WORKBOOK-FEATURE-INVENTORY-2026-12.md`.
- **Phase 4: Sign-off and issues (done on this branch).**
  - **Three-step sign-off (D4).** A department's weekly report closes with the three
    lines its workbook names: prepared, reviewed and approved, each labelled with the
    role that signs it (`sign` in the catalogue; for example QC is approved by the QP and
    Warehouse by the Logistics Manager). Each line is an authenticated act:
    - The signer re-enters their password (the Annex 11 idiom of the QC e-signatures).
    - The line records name, role, statement and time.
    - Rules in `app/signoff.py`; API in `app/api/signoffs.py`; migration 0075.
  - **Rules.**
    - Lines are signed in order.
    - One person signs one line (four-eyes).
    - The signer holds the WWF role mapped from the line's workbook role. A
      department's own manager role must also belong to that department.
    - ADMIN never signs.
    - Signing "prepared" is the submission: it locks the report, and that week's
      registers with it.
    - Before that, the workbook's submit checks are shown as warnings: blocked tasks
      without a reason, overdue tasks, and open issues with no date that are not
      pending.
  - **Reopen.**
    - It needs a reason of at least 10 characters and the password.
    - QA or an executive may always reopen. Otherwise only the last signer may
      withdraw their own step while nothing later stands on it.
    - The signatures are superseded, not deleted. The week log keeps every
      signing and reopening.
    - `document_signoffs` and `document_events` are append-only for the app role.
  - **Reading another department's report.** A reviewer outside the department (QA
    reviews every department) may read the reports they sign. The **Sign-off** view
    lists the reports waiting for your line, next to the report itself.
  - **The single lock stays** for the org-wide document, plan documents and
    departments the workbooks do not cover (Security).
  - **Issues register.**
    - Numbered sections (the workbook's `И-n`) get their number from the system once.
      It is never typed, changed or reused.
    - `POST /registers/{department}/{week}/carry` (↪ in the Registers view) brings last
      week's open rows (issues, deviations, CAPAs …) into this week. A carried row keeps
      its number and key.
  - **Second-opinion review.** `nvidia/nemotron-3-ultra-550b-a55b` reviewed the phase 4
    diff and returned 12 findings. Four were real and fixed: reopen re-checked inside
    the privileged transaction, concurrent signing returns 409, the preparer cannot
    reopen after review, and the issue number is immutable. One was partly real:
    concurrent carry is now idempotent. The rest were checked and rejected, with the
    reasons in the PR.
- **Phase 5: Year documents (done on this branch; the plan calculators followed after Phase 7).**
  - The annual report, the operational report and the plan / roadmap / budget for the
    next year are kept per department-year in the same registers as the weeks. The
    period is the year, and the sections come from the catalogue's annual / ops / plan
    modes.
  - Cultivation's and Production's plans (cplan / dplan) are stored the same way.
  - **Import.** An annual workbook file (`pp-dept-annual/1`) fills them. As for a
    week, a re-import replaces what the file owns and keeps rows entered in WWF.
  - **Calculations** (`app/api/yeardocs.py`, `GET /registers/{dept}/{year}/calculated`).
    WWF computes from its own data what the workbooks compute:
    - how the figures were calculated;
    - work by type;
    - work by month (the month of the ISO week's Thursday);
    - the status of every weekly register (items / closed / open);
    - the roadmap by month of the next year;
    - budget sums (MKD, ≈EUR at the catalogue's rate, incl. VAT, open lines);
    - the automatic risk level (likelihood × impact: ≥6 High, ≥3 Medium).
  - **Fill.** The roadmap is filled from the year's unfinished tasks and open issues,
    and the workload table from the year's figures. The next year's column stays as
    typed.
  - **Accepting the plan for the next year.** Each roadmap milestone becomes a planned
    task in its start week, with a due reminder in its end week. Accepting again
    updates them (stable `external_ref`), and a completed task is never reopened.
  - **Web.** The Registers view has Week · Annual · Operational · Plan (and the
    Cultivation / Drying plan where it applies) with a year picker, the calculated
    tables, the sums, the fill buttons and "Accept the plan".
  - **Plan calculators (done after Phase 7, 17.12.2026).** The calculators of the
    Cultivation and Production workbooks now run in WWF:
    - **Ported, not rewritten.** The workbook's `cultivation_plan.js` and
      `production_plan.js` are in `backend/app/plans/`: the cultivation build
      (`cpBuild`), the drying build (`dpBuild`), the loading of Cultivation's
      harvests, and the gantt, month, check, year and week tables.
    - **Checked against the workbook itself.** Ten scenarios were run through the
      workbook's own JavaScript in node and through the port. Every build, gantt,
      month table, check and week list is the same. The workbook's outputs are kept
      as golden fixtures (`tests/fixtures/plans`, `test_plan_ports.py`), so CI keeps
      the port equal to the workbook.
    - **Fills.** Rooms from the premises layout; "Build the annual plan"; "Load the
      harvests from the Cultivation plan"; "Build the plan".
    - **Rebuilds.** A rebuild keeps each slot's key, row id and number. Batches that
      are under way, harvested, cancelled or changed by hand stay as they are. The
      batch key, signature and cultivation reference are hidden row fields that a
      person's edit keeps.
    - **Differences from the workbook, on purpose:**
      - The plan year is the year the registers are opened on.
      - Last year's batches are read as context, so a room still taken over New
        Year is respected, but they are never rewritten.
      - Production reads Cultivation's batches from the database by the stable batch
        key instead of a file. The "older file" question does not arise, and what a
        load changed is returned to the person and listed by the check.
    - **Not carried over.**
      - The SVG room maps; the gantt and the check show the same plan.
    - **This week's steps as tasks (done the same day).** "Add this week's steps as
      tasks" (`cweek` / `dweek`, `POST /registers/{dept}/{week}/fill/week-steps`):
      - Each step of the plan in the week becomes a WWF task in the department, found
        again by its stable step id (`external_ref` `pp-plan:<dept>:<step id>`).
      - A task that is still pending follows the plan when the date moves. A task under
        way keeps its own dates and is reported as "started with another date than the
        plan", as in the workbook.
      - Tasks carry the tag of the plan they belong to (`plan-2027`, `cplan`/`dplan`).
      - The week reads the plan of its year and of the next one, because a plan's first
        cuttings fall in the year before it. Before this, those steps were missing from
        December's weeks.
      - Delegation: `qwen/qwen4-35b-a3b` drafted the endpoint. One defect was fixed:
        it compared the department code with "Cultivation", so every call would have
        been refused. A `qwen` review raised 4 findings; all were checked and rejected:
        - week 1 across New Year: the Thursday rule is the ISO definition;
        - concurrent duplicates: there is a unique key, and the import handles the race;
        - Production's events: same fields as Cultivation's;
        - a missing `skipped` key: the import always returns it.
      - Tests: `test_plans.py::test_this_weeks_steps_become_tasks` and one jsdom case.
    - **Delegation (NVIDIA NIM).**
      - `qwen/qwen4-35b-a3b` drafted both ports. The differential run found and
        fixed:
        - in the cultivation port, 8 defects: a missing import, the stagger
          rounding the flowering days before averaging (the workbook does not),
          Python's half-to-even rounding instead of `Math.round`, batch numbers
          and kg written as `10.0` / `6.0`, a signature serialised with different
          spacing (every calculated batch would have looked hand-edited), the
          check's sort order, a straight-quote text, and a number type;
        - in the drying port, 10 defects: a gantt week loop that never ended, a
          missing import, a Python 3.11 f-string error, a bilingual join that
          mixed the halves, a label prefix, rounding, and number formatting in
          rows, texts and tables.
      - `nvidia/nemotron-3.5-lightning-30b-a3b` drafted the screen renderer. It was
        not usable (DOM nodes instead of HTML, gantt cells indexed by week number,
        an undefined function, one-row week table, Macedonian typos) and was
        rewritten by hand.
      - `qwen/qwen4-35b-a3b` reviewed the integration. Its 4 findings were checked
        and rejected:
        - toast XSS: `GF.toast` escapes;
        - cross-department read: the documented Production ← Cultivation handoff,
          same organisation, Production's scope checked;
        - an empty week for other departments;
        - empty rules: the calculators answer with the "data missing" list, which
          a test covers.
    - **Tests.** `test_plan_ports.py` (10 golden scenarios), `test_plans.py` (3:
      build and stable rebuild with a hand-edited batch, Production following
      Cultivation by key including a moved harvest, scope and departments without
      a plan), `plan-calc.test.js` (3).
  - **Found and fixed while testing through nginx.** `/workbook` and `/registers` were
    proxied neither by nginx (production and e2e) nor treated as API by the service
    worker. Every Phase 1–5 call from the app would have answered 405 in production.
    The guard test `sw-api-routes.test.js` read only `api.js`; it now reads every view.
- **Phase 6: Executive loop (done on this branch).**
  - **What the workbooks do.** The executive workbook collects every department's requests
    (weekly issues, the annual "decisions needed", the plan's recommendations), the
    executive decides each one (approved / deferred / rejected / more information needed) and
    gives directives to one department or to all of them. A `pp-exec-directives/1` file then
    carries both back to each department, whose plan has a "Management directions" section
    where the department writes its answer and the state.
  - **Tables (migration 0076).** `exec_directives` (target department or NULL = all, owner
    role, due date, priority, status open/in progress/completed) and `exec_decisions` (one
    row per request key per organisation, the year the request belongs to, the decision and
    a note). Both are org-isolated with forced RLS and carry the audit trigger.
  - **Requests are derived, not copied.** `GET /executive/requests?year=` reads them from
    the registers each time: a weekly issue is keyed `i:<dept>:iss:<row_ref>`, a text line in
    annual.decisions / plan.p_rec / ops.recommend `i:<dept>:<mode>.<section>:<row_ref>:<n>`.
    A decision whose request has since been removed is still listed, marked as an orphan.
    Department managers see their own department's requests and decisions, read-only.
  - **The loop closes in the department's plan.** A decision or a new directive writes rows
    `dec:<key>` / `dir:<id>` into that department's plan.directions for the year, through
    the same upsert the import uses. The department's answer and state are never
    overwritten, so a re-decision or an edited directive updates the text only. The
    department can also pull them itself ("Load the directions and decisions from
    management") or import a `pp-exec-directives/1` file. `GET /executive/directions` gives
    the executive every answer in one table.
  - **Screen.** "Decisions" in the analytics group (executives and managers), with decision
    selects, the directive form, the directive list with status, and the answers table.
    Notifications `exec_decision` and `exec_directive` go to the department's managers.
  - **Proxy.** `/executive` is added to both nginx configurations and to the service worker's
    API list (the guard test scans every `_req` call).
  - **Tests.** `test_execloop.py` (4), `decisions-view.test.js` (2); neighbouring backend
    suites, frontend 810/810 and e2e 16/16 green.
  - **Second opinion.** The diff was reviewed by `qwen/qwen4-35b-a3b` through
    `ops/agent/nim.py`. 2 of 9 findings were real and are fixed: a directive id interpolated
    into an inline handler (now passed through `data-id`, since entity-escaping does not
    protect a JS string inside an attribute) and an unbounded year stepper. Rejected with
    reasons: cross-org/department leaks (forced RLS on all four tables; a manager's request
    list is scoped before decisions are attached), lost answers under concurrency
    (`ON CONFLICT DO UPDATE` locks and reads the latest committed row), answer overwrite on
    import (the overlay keeps the existing answer), sub-department targeting (workbooks
    exist per top-level department by design).
- **Phase 7: Assistant actions (done on this branch).**
  - **What the workbooks do.** The chat answers a request with an `<<<ACTIONS>>>` list (add,
    edit or delete a row), shows each with a checkbox, and "Apply the ticked ones" writes them
    with a one-click undo. The model is called with a provider key held in the browser, or
    through a third-party relay.
  - **What WWF does instead.** The browser holds no key and calls no model. The request goes
    to `POST /registers/{dept}/{period}/assist?mode=`. The server sends the model a prompt
    built from that department's registers, through the Letta binding of a new AI function,
    `register_assist` (elevated roles; an administrator binds it in Settings → AI like any
    other). The model's answer is checked and **kept server-side** (`assistant_proposals`,
    migration 0077).
  - **What the assistant may touch.** It follows the workbook's agent rules:
    - entered sections only: never a calculated one, never one marked `noagent` or `decision`;
    - never a field marked `decision` (a QC verdict, a supplier approval);
    - never the system fields `no` and `carried_from`, and never a `days` field;
    - never a locked week.
    - Select values are matched by either half of the option. `DD.MM.YYYY` dates are
      converted; impossible dates are refused.
    - At most 40 items, and one change per row.
    - Everything refused is listed with its reason. The register data reaches the model
      fenced as data, never as instructions.
  - **Confirming.** Only the person who asked can apply, discard or undo.
    - Nothing is pre-ticked.
    - The person may edit the proposed values. Their edits go through the same row
      validation, and cannot reach a decision or system field.
    - An item whose row changed after the proposal, or whose field has since become a
      decision field, is refused (409), and nothing is written. Apply is one transaction.
  - **Undo.** It restores every row (a deleted row comes back with its id) while nobody has
    changed those rows since. Otherwise it refuses, and the rows are undone by hand.
  - **Screen.** "✨ Assistant" in the registers view (not on a locked week): request box,
    summary, one card per item with editable values, the old value struck through for edits,
    the removed row shown for deletes, "Apply the ticked ones" / "Tick all" / "Discard", then
    "Undo".
  - **Not carried over.** The workbook's provider keys, relay, browser-side RAG and its own
    memory store. Letta keeps the agent's memory, server-side.
  - **Tests.** `test_assist.py` (8: agent rules, ticked-only apply with edits, asker-only,
    stale row, field turned decision, undo incl. delete, locked week, parser) and
    `register-assist.test.js` (3). Neighbouring backend suites 158 passed, frontend 813/813,
    e2e 16/16, bandit clean.
  - **Delegation (NVIDIA NIM, `ops/agent/nim.py`).**
    - `qwen/qwen4-35b-a3b` drafted the reply parser and normalizer: 3 defects fixed (an
      unhashable place/row silently dropped every action, deletes were not checked against a
      writable place, number formatting).
    - It drafted the backend tests: rewritten by hand (department code instead of id, an
      undefined variable); its scenario list was kept.
    - It drafted the review panel: 6 defects fixed (edits lost on re-render, a non-existent
      language flag, empty delete cards, the request text lost on re-render, Macedonian errors
      including a Latin-script word, off-system styles).
    - `qwen/qwen4-35b-a3b` and `nvidia/nemotron-3-ultra-550b-a55b` reviewed the diff. Two
      findings were real and are fixed (re-check stored fields against the current
      definition; the proposal's own org on an undo re-insert), plus a confirm before Undo.
      Rejected after checking:
      - org-wide bypass: only the asker applies;
      - system fields: already excluded, and tested;
      - per-section lock: the lock is per department and week;
      - re-inserting a deleted row with its own id: on purpose;
      - cross-tab state: each tab has its own;
      - CSRF: authentication is by header token;
      - person edits skipping coercion: `validate_row` is the gate.

## 6. What Phase 1 deliberately does not do

- It does not render the archived registers. They are stored now and shown from Phase 3.
- It does not rename departments. A workbook code is resolved through an alias table
  (`fertigation`→`irrigation`, `warehouse`→`logistics`, `maintenance`→`tooling`,
  `qa`→`quality_assurance`). `qp` and `procurement` resolve to no department until D1 is
  decided; their files are still archived, and their tasks import without a department.
- The workbook `owner` is free text, often a role, while WWF's owner is a username. The
  importer files tasks under the importing user and keeps the original owner and helpers
  in the archived file.

## 7. Decisions for the owner

**All five accepted by the owner on 17.12.2026, as recommended.**

**D6 — sign roles WWF did not have. Decided by the owner on 17.12.2026.**
- *Procurement Officer* (prepares Procurement's report): the **Procurement manager**. A new
  department-scoped manager role, `PC_MGR` (users migration 0014, tasks migration 0078
  for the tasks DB's own `app.is_elevated()`), whose home department is `procurement`;
  a PC_MGR of another department cannot sign.
- *Finance* (reviews it): the **CEO or the COO**. The approval line stays CEO (or OWNER).
  Four-eyes still applies: one person signs one line, so a CEO who signs Finance cannot
  also approve — the usual path is COO reviews (Finance), CEO approves.
- *Warehouse Keeper* and *Fertigation Technician* are staff. Staff do not open report
  documents in WWF, so their department's manager (WH_MGR, IR_MGR) prepares instead —
  unchanged until staff sign-in to documents is wanted.
- What the owner still does in the app: give the Procurement manager's account the role
  "Procurement Manager" with the department Procurement. No code knows who that is.


- **D1 – Department set.** Add `qp` and `procurement`, and rename fertigation, warehouse
  and maintenance to match the workbooks? Or keep WWF's codes and map aliases forever?
  *Recommendation:* add the two missing departments and keep WWF's codes with display
  names matching the workbooks; codes are stable keys and renaming them touches every
  task row.
- **D2 – Week window.** Move weekly documents from Fri→Thu to R14 (ISO week; report
  window Sat→Fri; due Friday 14:00)? *Recommendation:* yes, R14 is the newer ruling.
- **D3 – Hours.** Demote hours to optional detail and use progress % and days as the
  headline effort, as the workbooks and WWF's analytics already do? *Recommendation:* yes.
- **D4 – Sign-off.** Three steps (prepared / reviewed / approved), each an authenticated
  user, replacing the single lock? *Recommendation:* yes.
- **D5 – QMS and QC LIMS add-ons.** Leave them dormant in the code, or remove them in a
  separate change? *Recommendation:* leave them dormant until the department workflow has
  replaced the workbooks in practice, then remove them in one reviewed change.
  **Outcome (owner, 17.12.2026): neither removed nor left dormant.** The QC LIMS stays
  for its department, and nothing is retired: Cultivation, Harvest and Propagation
  depend on `qc_products` and `qc_batch_genealogy`, so the LIMS is not a detachable
  add-on. Only the Document Engine wizard ("QMS Studio" / "Create") is **hidden**, and
  the navigation was reorganised (§8). The new workbooks already carry the QMS elements
  of each department (deviations, CAPA, change control, document control, supplier
  qualification, calibration, complaints and recalls), and those are in the Department
  registers.

## 8. Navigation (17.12.2026)

**Why.** Every role was walked through the running app (15 roles, every module, every
rail item, 498 screens; `web/e2e/audit-roles.cjs`). The views had put themselves into the
rail one by one, each before an anchor, so the order depended on script load order and a
group label belonged to whatever sat above it:

| Before | Problem |
| --- | --- |
| Task rail, manager: Operations [My Day, **Search**, My Week …] / Management [Approvals, Registers, Sign-off, Report, Coordination, Dashboard, Team, **Import, AI Intake**] | Search under Operations; nine unrelated items under one label |
| Quality Control rail: one group "QMS STUDIO" holding Create and all eleven QC screens, in arbitrary order | label wrong for eleven of twelve items |
| Audit and Biosecurity rails under a group called "FLOOR" | a floor label over no floor |
| Mandatory module picker on every login, even with one module | a choice of one |

**Research.** Guidance from SAP, Atlassian (Jira), Apple (HIG) and NN/g on sidebars:
group items by what the user is trying to do; label in the users' vocabulary; every group
has a title; navigation must not shift between screens; do not restructure casually (it
breaks learned behaviour). The owner's own mockup (`design/mass-weed-mockup/nav.js`)
asks for Operations (everyone), Manager (managers only), QMS, System.

**Decision.** A declarative layout (`groups` per module, `GF.layoutNav`) replaces
placement by anchor. Result:

| Module | Groups, in order |
| --- | --- |
| Task Management | Work [Search, My Department, My Day, My Week, Board, Timeline, Calendar] · Team & approvals [Approvals, Sign-off, Coordination, Team] · Reports & records [Report, Department registers, Dashboard] · Add data [AI Intake, Import] · System [Inbox] |
| Quality Control | Release & certificates [Certificates, Register] · Samples & testing [Samples, eCoA intake, Laboratories, Water/stability, OOS & CAPA] · Specifications [Specifications, Product catalogue] · Traceability [Batch genealogy, Custody] · System |
| Cultivation & Facility | Grow & harvest [Cultivation, Irrigation, Harvest] · Premises [Facility] · System |
| Biosecurity & Waste | Biosecurity [Decontamination, Destruction] |
| Audit & Compliance | Audit [Audit trail, Audit readiness] |
| Analytics & Executive | Overview & decisions [Executive, Analytics, Workload, Executive report, Decisions] |

An operator sees Work, Team & approvals (Coordination, Team), Reports & records, Add data
and System, with only the items the role may open. Empty groups are not shown. The module
named "QC & QMS" is now "Quality Control".

**Second opinions (NVIDIA NIM).** `qwen/qwen4-35b-a3b` and `nemotron-3-ultra-550b-a55b`
critiqued the proposal independently. Taken: Search is not a system item; "Floor" is a
spatial label, not a task; the two Analytics groups were synonyms and are one; "Capture"
is system vocabulary ("Add data"); eCoA intake is where laboratory results come in, so it
sits with testing; no picker when there is one module. Not taken: splitting Work into two
(seven related views are fine), merging QC groups to fewer than four (they would no
longer predict their contents), moving Facility out of Cultivation's module. Their
Macedonian labels were not used (a Latin letter inside a Cyrillic word, invented
words); the Macedonian is the workbooks' own vocabulary.

**Bugs the walkthrough found, fixed.** An operator opening Report asked for an AI summary
the role may never use (refused with 403 every time); the registers button was labelled
"Assistant" beside the header's own Assistant (now "Propose changes"). Left as designed:
`404 /reports/documents` means "nothing compiled this week".

**Tests.** `nav-layout.test.js` (8: every key claimed by one group, builder unreachable,
QC order, no Floor over Audit, unclaimed items kept under More, short operator rail,
Macedonian, one-module shortcut), `report-view.test.js` (+1),
`web/e2e/tests/workbook-journey.spec.js` (4, real browser), `qms-studio.spec.js`
(hidden builder; the old assertions are `test.skip`).
