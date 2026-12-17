# Handover — Purely Plant QC Platform, content & tracking

**Date:** 17.12.2026 · **Repository:** `CoA_TRACK` (GitHub `3p4e/CoA_TRACK`) ·
**Scope:** the department-workbook HTML platform, the QC content and reports it carries,
and the activity-tracking system behind the weekly plan/report.

This is a single, self-contained handover so that **any agent or engineer can continue the
work on another platform**. Every path below is relative to the repository root
(`/home/user/CoA_TRACK`) and is written in backticks. Commands are the exact ones used in
this repository. Where a fact is not yet confirmed it is listed in
[§8 Open points](#8-open-points--to-do), not stated as settled.

---

## Table of contents

1. [Overview & purpose](#1-overview--purpose)
2. [The department-workbook HTML platform](#2-the-department-workbook-html-platform)
3. [QC content & reports](#3-qc-content--reports)
4. [Tracking](#4-tracking)
5. [Regenerate everything — command sequence](#5-regenerate-everything--command-sequence)
6. [Conventions & rulings](#6-conventions--rulings)
7. [Consolidation with Weekly Weed Flow](#7-consolidation-with-weekly-weed-flow)
8. [Open points / to-do](#8-open-points--to-do)

---

## 1. Overview & purpose

**Purely Plant DOOEL Skopje** produces pharma-grade **medical cannabis** (dry cannabis flower
for medical use, intermediate bulk product) in Skopje, North Macedonia. The Quality Control
(QC) department runs this repository to plan and report its work and to build the QC
documents that support it.

Three things live here and are the subject of this handover:

- **The department-workbook HTML platform** (`docs/departments/workbook/`) — one self-contained
  HTML "workbook" per department, built from a shared engine, that holds each department's
  weekly plan/report, annual report, operational report and 2027 plan/roadmap/budget.
- **QC content & reports** (`docs/qc/`) — the weekly QC plan/reports (2025-W30 … 2026-W50),
  the 2026 annual and operational reports, the 2027 QC Plan, Roadmap & Budget, and the
  meeting documents.
- **Tracking** (`tracking/`) — the append-only ledgers of commits, Drive saves and sessions
  from 14 repositories, from which each week's effort is built.

**Bilingual throughout.** Every visible text is **Македонски | English** (Macedonian first),
decimal commas on the Macedonian side.

**Status of the in-house tools (ruling R24, 15.12.2026).** None of the electronic systems built
in the QC department (the department workbooks and executive overview, Weekly Weed Flow /
WWF with QC LIMS, DocEngine, CoA_TRACK / COQ_GEN / certificate library, the potency range
builder, the tracking/report tools, the GrowFlow connection, and the like) is officially in
use. They are **во тестирање, помошна алатка, надвор од системот за квалитет (QMS), не се
валидирани | in testing, help tools, outside the quality system (QMS), not validated**. Never
describe them as "in use", "live", "approved in the system" or a register "with electronic
signature" as if live. Historical facts (what was built and when) stay.

**"in-house" stays untranslated in Macedonian (ruling R25, 17.12.2026).** The English term
*in-house* (in-house testing, in-house microbiology, in-house HPLC, parallel in-house testing)
is kept as the English word on the Macedonian side too, like the untranslated abbreviations
(QC, HPLC, GMP). Never render it as "во куќа / во куќата / во домашни услови"; "во нашата
лабораторија" is only for the literal English "in our laboratory". Judge each bilingual string
by its English pair.

**Document codes.** Never invent a document code (ruling R22). Use only the house codes in
`docs/qc/DOCUMENT_CODES.md` (and the machine-readable register `docs/qc/document_codes.json`),
taken from the approved master lists QALI 001 / QAT 001 / QAT 002 / QAT 003 in RAGflow dataset
**DB3_PP_CURRENT**. House form is `<DEPT><TYPE><NNN>` (e.g. `QCSOP012`, `QCWI 001`, `QCLB 005`,
`QCT 016`, `QCSP001`, `QCSPW 004`; annexes `A01` with a Latin **A**). No `PP-` prefix, no hyphens,
no version inside the code. A draft without an assigned code is named by its **title** +
**"нацрт, без шифра | draft, no code yet"**.

---

## 2. The department-workbook HTML platform

Directory: `docs/departments/workbook/` (see `README.md`, `DESIGN.md`, `USER_GUIDE.md`,
`CHANGELOG.md`, `VERSION` — currently `2026.12.12-1`).

### 2.1 Architecture

One **engine** is assembled into one self-contained HTML file per department by a Python build
script. Nothing is served; every page is a single file that runs offline in a browser and keeps
its data in that browser.

| Piece | Path | Role |
|---|---|---|
| Template | `docs/departments/workbook/template.html` | the shell with markers the build fills |
| Styles | `docs/departments/workbook/src/style.css` | all CSS (incl. the mascot keyframes) |
| UI core | `docs/departments/workbook/src/ui.js` | tabs, rendering, language toggle, version stamp |
| Autosave | `docs/departments/workbook/src/autosave.js` | browser storage, automatic backup file, export |
| AI block | `docs/departments/workbook/src/ai_block.js` | AI providers, key-check, relay, **Whisper** STT |
| Assistant chat | `docs/departments/workbook/src/intake_chat.js` | the "Blaze" assistant, chats, memory, RAG, file ingest |
| Mascot/agent | `docs/departments/workbook/src/agent.js` | the movable animated flame, proposals, review window, speaking |
| Daily tasks | `docs/departments/workbook/src/daily_tasks.js` | daily tasks by process + weekly board |
| Cultivation plan | `docs/departments/workbook/src/cultivation_plan.js` | annual cultivation plan |
| Production plan | `docs/departments/workbook/src/production_plan.js` | annual drying/production plan |
| Shell fragment | `docs/departments/workbook/src/shell.html` | small HTML fragment inserted into the template |
| AI config | `docs/departments/workbook/ai_config.json` | provider/model defaults per function |
| Assets | `docs/departments/workbook/assets/` | embedded images + the fire-spirit loop (`fire_spirit.webm`, `assets/fire/*.webp`); originals in `assets/source/` |
| NVIDIA relay | `docs/departments/workbook/relay/nim-relay/index.ts` | small relay for NVIDIA calls (see `relay/README.md`) |

**Build.** `build_workbooks.py` reads `template.html`, replaces its markers
(`/*__STYLE__*/`, `/*__UI__*/`, `<!--__SHELL__-->`, `/*__AUTOSAVE__*/`, `/*__AI_BLOCK__*/`,
`/*__INTAKE_CHAT__*/`, `/*__AGENT__*/`, `/*__DAILY__*/`, `/*__CPLAN__*/`, `__CONFIG__`) with the
`src/*` files, base64-embeds the fire video and images, then writes one file per department.
Each marker must appear in `template.html` **exactly once** or the build stops (a safety check).

**Outputs — the 9 department workbooks:**
`docs/departments/workbook/PP_Cultivation_Workbook.html`,
`PP_Fertigation_Workbook.html`, `PP_Maintenance_Workbook.html`, `PP_Procurement_Workbook.html`,
`PP_Production_Workbook.html`, `PP_QA_Workbook.html`, `PP_QC_Workbook.html`,
`PP_QP_Workbook.html`, `PP_Warehouse_Workbook.html`.

**The executive overview** shares the same engine. Built separately by
`docs/reports/exec_src/build_executive.py` (with `docs/reports/exec_src/exec_app.js`), which
**copies the AI/speech/export/file-intake code out of `template.html` at build time** so the two
stay identical, and writes `docs/reports/EXECUTIVE_WEEKLY_COMPILE.html`. It ingests the department
workbook files (weekly `pp-weekly-dept`/2, annual `pp-dept-annual`/1).

### 2.2 Features and where each lives

- **Weekly plan/report tab** — the week's plan and report in one tab; `src/ui.js` renders it,
  `src/autosave.js` persists it. This is the per-department equivalent of the standalone QC
  weekly report (§3).
- **Annual 2026, Operational 2026, and Plan/Roadmap/Budget 2027 tabs** — the four reporting
  surfaces each workbook carries; the department's content comes from `build_workbooks.py`.
- **Plan acceptance** — accepting a year's plan fills the next year's weeks with the planned
  items (the two annual planners are `src/cultivation_plan.js` and `src/production_plan.js`;
  acceptance is exercised by the `plan_accept_test.js` suite, "…'s plan fills the year").
- **The "Blaze" assistant / the flame** (`src/intake_chat.js`):
  - **Reads the open page** and answers about it;
  - **Chat actions that edit entries** — the model may emit a `<<<ACTIONS>>>` block that adds or
    changes entries in the workbook;
  - **Context-aware suggested questions** — a `<<<NEXT>>>` block, with a `CHAT_SUGG` fallback;
  - **Multiple chats in folders** — stored per document under `pp-chats:<code>`; rename, move,
    search, delete; backed up inside `_prefs.chats`;
  - **Memory** — automatic memory plus a "dream" consolidation, stored under `pp-mem:<code>`;
  - **Document search / RAG** — `ragAdd` / `ragSearch` over a local **BM25** index;
  - **File ingest with a progress indicator**;
  - **Large-workbook chat context** — the context handed to the model is the open tab + a week
    index + budget lines + the records matched to the question, kept within ~60k characters.
- **The mascot / animated flame** (`src/agent.js`, keyframes in `src/style.css`):
  - **Movable** (`fabMovable`), position saved under `pp-wb:fab-pos`;
  - **Continuously animated** CSS keyframes, with a **`prefers-reduced-motion`** fallback;
  - **Proposals + review window** — the agent proposes entries the user reviews before they land;
  - **Speaking** (read-aloud).
- **Whisper local STT** (`src/ai_block.js`) — local speech-to-text with a progress indicator,
  a timeout, cancel, and a **browser-recogniser fallback**.
- **AI provider settings + relay** (`src/ai_block.js`, `ai_config.json`, `relay/`) — choose
  provider and model per function; a **key-check** and **AI-job timeout + cancel** guard.
- **Charts, budgets, themes, autosave/backup/export, page language (UIL)** — across `src/ui.js`,
  `src/autosave.js` and `src/style.css`; export to PDF, Word (.docx) and Markdown; dictation and
  read-aloud; bilingual and draft buttons.

### 2.3 Build command sequence

```bash
python3 docs/departments/workbook/build_workbooks.py     # the nine department workbooks
python3 docs/reports/exec_src/build_executive.py         # the executive overview
node   docs/qc/reports/workbook_weeks/make_seeded_qc.js  # the QC workbook with W41–W50 inside
```

A release: bump `docs/departments/workbook/VERSION`, build all three, run the tests, replace the
shared copies.

### 2.4 Tests

Location: `docs/departments/workbook/tests/`. Playwright drives **Chromium only** (Firefox,
Safari and real phones are checked by hand). A full run is **~30 minutes**; run **one browser at
a time**.

```bash
cd docs/departments/workbook/tests
python3 make_fixtures.py          # once: builds the test documents (fixtures/)
node run_tests.js                 # every suite (the "live" suite needs an NVIDIA key)
node run_tests.js fixcore ai      # selected suites
```

Results go to `tests/out/summary.md` and `tests/out/results.json`. The suite registry is in
`run_tests.js`; suites live in `suites_a.js`, `suites_b.js`, `suites_c.js` and the review-fix
files `suites_fix_core.js`, `suites_fix_exec.js`, `suites_fix_plans.js`, `suites_fix_intake.js`,
`suites_fix_demo.js`, `suites_fix_review2.js`, `suites_fix_usability.js`. Standalone test files
in the same folder cover individual features: `blaze_test.js`, `chat_actions_test.js`,
`chat_suggest_test.js`, `chat_threads_test.js`, `chat_context_large_test.js`,
`auto_memory_test.js`, `memory_rag_test.js`, `ingest_test.js`, `whisper_test.js`,
`fab_move_test.js`, `plan_accept_test.js`, `ai_job_guard_test.js`, `key_check_timeout_test.js`,
`exec_ready_test.js`, `usertest_full.js` (shared helpers in `lib.js`). Recorded run results:
`tests/RESULTS_2026-12-11.md`, `tests/RESULTS_2026-12-12.md`.

---

## 3. QC content & reports

Directory: `docs/qc/`.

### 3.1 Weekly QC plan/reports

- **Data:** `docs/qc/reports/weeks/data/*.py` — **73 weekly files**, `2025-W30.py` …
  `2026-W50.py` (including 6 reconstructed weeks and logbook-derived micro tasks). Each file is
  Python describing that week's tasks/tests/CoQ/dev/issues/next.
- **Builder:** `docs/qc/reports/weeks/build_html_report.py` → the per-week HTML
  (`docs/qc/reports/weeks/QC_Plan_Report_<YYYY>-W<NN>.html`), plus the combined archive
  `QC_Plan_Report_2025-W30_to_2026-W50.html`. Other builders in that folder:
  `build_filled_weeks.py`, `build_period_report.py`; PDF export `export_pdf.py` (A4 portrait,
  ruling R17).
- **Submission exports (combined):**
  `docs/qc/reports/weeks/QC_Plan_Report_2026-W41_to_2026-W49_submission.{html,pdf}`,
  `QC_Plan_Report_2026-W41_to_2026-W50_submission.{html,pdf}`, and
  `QC_Plan_Report_2026-W41_to_2026-W50_submission_all.pdf`.
- **Standalone interactive report:** `docs/qc/reports/QC_WEEKLY_PLAN_REPORT.html`
  (design notes `QC_WEEKLY_PLAN_REPORT_DESIGN.md`); Word template
  `WEEKLY_QC_GMP_REPORT_TEMPLATE.{md,docx,pdf}`.
- **Method (standing rule):** `docs/qc/reports/REPORTING_METHOD.md` — read it every time;
  it holds the ruling register (R0…R25) and the source order (Open Brain → previous reports →
  method → tracking ledger → repositories → Drive incl. Cowork `AI/TASK_LOG` → BigAGI history).

### 3.2 The reconciled 73-week workbook

Directory: `docs/qc/reports/workbook_weeks/`.

- **Reconciled workbook:** `PP_QC_Workbook_2025-W30_2026-W50_reconciled.html`
  (backup `PP_QC_2025-W30_2026-W50_reconciled_backup.json`). Earlier non-reconciled build:
  `PP_QC_Workbook_2025-W30_2026-W50.html` (backup `PP_QC_2025-W30_2026-W50_backup.json`).
- **W41–W50 seeded workbook:** `PP_QC_Workbook_2026-W41-W50.html`
  (backup `PP_QC_2026-W41-W50_backup.json`; also `PP_QC_2026-W50_backup.json`).
- **Reconcile / dump / convert chain:**
  `dump_all_weeks.py` (and `dump_weeks.py`) dump every `weeks/data/*.py` to JSON →
  `convert_all_weeks.js` (and `convert_weeks.js`) convert to workbook shape →
  `reconcile_all_weeks.js` merges the converted weeks with the curated submitted entries
  (`PP_QC_2026-W41-W50_backup.json`), per the usage line in the file:
  ```bash
  python3 -I dump_all_weeks.py > all.json
  # convert_all_weeks.js writes conv.json from the dumped CONV
  node reconcile_all_weeks.js conv.json
  ```
  Nothing is invented; every change is written to
  `RECONCILIATION_LOG_2025-W30_2026-W50.md` (differences: `W41-W50_differences.txt`).
- **Seeding scripts:** `make_seeded_qc.js` (QC workbook with W41–W50 inside),
  `make_seeded_all_qc.js` (the full reconciled set), `make_qc_w50.js`; section source
  `make_sections.py` + `sections_2026_2027.json`; PDF via `render_pdf.js`.

### 3.3 2026 annual + operational reports

Directory: `docs/qc/reports/annual/`.

- **Data:** `data_2026.py` (annual), `ops_2026.py` (operational), `plan_2027.py`,
  `proj_stats_2026.json`.
- **Builders:** `build_annual_report.py`, `build_ops_report.py`, `build_md_reports.py`;
  PDF via `render_pdf.js`.
- **Outputs:** `QC_Annual_Report_2026.{html,docx,md,pdf}`,
  `QC_Operational_Report_2026.{html,docx,md,pdf}`.
- **CEO package:** `docs/qc/reports/CEO_package_2026-12-09/` (and `.zip`) with `PDF/`, `Word/`
  and `AI_agent_Markdown/` copies of the annual report, operational report, 2027 plan/budget,
  open issues and the W41–W49 plan/report submission.

### 3.4 2027 QC Plan, Roadmap & Budget

Directory: `docs/qc/plan2027/`.

- **Source spreadsheet:** `source/PLAN_Odgleduvanje_2027.1.xlsx`.
- **Extractor:** `make_qc_plan_2027.py` → `qc_plan_2027.json` (+ `qc_plan_2027_weeks.csv`);
  prices in `prices_2027.json`.
- **Final builder:** `final/build_final.py` (helpers `final/print_html.py`,
  `final/docx_style.py`; PDF via `final/render_pdf.js`) → in `final/`:
  `QC_Plan_Budget_2027.pdf`, `QC_Plan_Budget_2027.docx`, `QC_Plan_Budget_2027.xlsx`,
  `QC_Plan_2027.json`, `QC_Plan_2027_for_agents.md`, the schedule CSVs
  `QC_Plan_2027_schedule_months.csv` and `QC_Plan_2027_schedule_weeks.csv`, the embedded
  W41–W50 workbook `PP_QC_Workbook_2026-W41-W50.html`, and
  `Budget_2027_-_All_Departments_QC.xlsx`.
- **Current budget total: 4,520,504 MKD excl. VAT / 5,334,195 MKD incl. VAT.**
- **2027 scope (summary):** 33 batches / 29 releases; contract-lab release testing until
  accreditation, with **parallel in-house** testing; water PQ2/PQ3 plus monthly drinking-water
  sampling at CPH Kumanovo; GenLight **12 EM campaigns**; microbiology verification incl.
  *Pseudomonas aeruginosa* & *Staphylococcus aureus*; stability studies; Q1 verifications;
  immediate laboratory procedure rules incl. the ARI form. (Full text in
  `final/QC_Plan_2027_for_agents.md`.)

### 3.5 Meeting documents (MEMO 1 house template)

Directory: `docs/qc/reports/meetings/`.

- `QC_Meeting_Memo_2026-W51_nacrt.{docx,pdf}` — the one-pager with charts and the monthly
  allocation;
- `Presenterski_belezki_memo_nacrt.{docx,pdf}` — the presenter's notes;
- `Mesecna_proekcija_budjet_KK_2027_nacrt.{docx,pdf}` — the monthly projection;
- `2026-12-10_CEO_meeting_briefing.{md,docx,pdf}`;
- e-mail drafts `2026-12-10_email_department_workbooks.md`, `2026-12-11_email_W41-W50_submission.md`.

These were built on the **MEMO 1** house template via the Purely Plant document engine
(`pp-document-suite` skill) with scratchpad build scripts. (`nacrt` = draft.)

### 3.6 Other QC content under `docs/qc/`

Strain/potency specs and registers: `PP-QC-SPEC-001_Potency_Grades.*`,
`PP-QC-HO-001_Potency_Spec_Handover.*`, `PP-QC-REG-001_DryFlower_Register.docx`
(+ `PP-QC-REG-001_source_data.json`), `PP-QC-MYCO-001_Mycotoxins_all_batches.docx`
(+ `_source_data.csv`), `PP-QC-MB-001_Tranche1_Micro_Purity.docx`,
`PP-QC-Tranche1_Micro_Purity.{html,pdf}`, `PP-QC-GAP-001_Tranche2_Certificate_Gaps.docx`,
`docs/qc/deviations_2026/`, `docs/qc/strain_specs/`, and the OCR defect errata
`QC_ERRATA_*_v1.0.txt`. `DOCUMENT_CODES.md` + `document_codes.json` are the code register.

**CoQ Analysis Master.** The Certificate-of-Quality master was updated after **T3 signed
21.09.2026 → v58**. Certificate artefacts and registers live at the repository **root**
(`All_CoQs_FINAL_*.pdf`, `CoQ_*.{html,docx,pdf}`, `QCLB_020_Certificate_Issuance_Register.*`,
`coq_numbering_register.json`, `coq_real_data.json`, `CoQ_audit_log.csv`) and in `CoQs/`,
`DOCXs/`, `PDFs/`. (Re-uploading v58 to Drive is an open item — §8.)

---

## 4. Tracking

Directory: `tracking/` (see `tracking/README.md`).

- **Config:** `tracking/config.json` — **14 repositories** (including `WEEKLY_WEED_FLOW` →
  `https://github.com/3p4e/WEEKLY_WEED_FLOW`), timezone Europe/Skopje, week-block settings, bot
  authors, families, and the `reporting` block mirroring the REPORTING_METHOD rulings.
- **Collect commits:** `tracking/sync.py` → `tracking/ledger/commits.jsonl` (every commit, every
  branch, of all 14 repositories; mirrors in `~/.cache/pp-tracking/<repo>.git`); run log
  `tracking/ledger/sync_log.jsonl`.
- **Collect events:** the `*_to_events.py` adapters →
  `tracking/ingest_events.py` → `tracking/ledger/events.jsonl`. Adapters:
  `drive_to_events.py`, `sessions_to_events.py`, `potency_builder_to_events.py`,
  `bigagi_to_events.py`, `claudeai_to_events.py`, `cowork_tasklog_to_events.py`,
  `inbox_tasks_to_events.py`, `prompts_to_events.py` (redaction helper `redact.py`).
- **Build a week:** `tracking/build_week.py` → `tracking/weeks/<YYYY>-W<NN>.md` (readable, every
  timestamp), `.json` (the figures) and `.import.json` (import into the weekly report HTML to
  fill the work-time annex). Effort model: saves <60 min apart form one work block, counted from
  20 min before its first save to its last save (both settings in `config.json`).
- **Open Brain sync:** `tracking/openbrain_sync.py` (`pull` / `push`) — standing rules, rulings
  and task logs from other chats/computers.
- **The daily scheduled run** refreshes the ledgers and the Cowork `AI/TASK_LOG` sweep.
- **Open Brain capture is currently degraded:** the `capture_qc_task` MCP tool is unavailable, so
  tasks fall back to the ledger plus `tracking/openbrain_pending/` (reconnecting the MCP tool is
  an open item — §8). Per ruling **R23**, Open Brain is a read-only source only: no Open Brain
  entry or work on Open Brain itself ever goes into a Purely Plant document.
- Supporting dirs: `tracking/hooks/`, `tracking/embedding-service/`, `tracking/open-brain-mcp/`.

---

## 5. Regenerate everything — command sequence

Run from the repository root. Use **`python3 -I`** for repo scripts (isolated mode — untrusted
data dirs can shadow stdlib imports); set **`NODE_PATH`** to where Playwright is installed for the
Node scripts; **`soffice`** (LibreOffice headless) is used for DOCX→PDF on Linux.

```bash
# 1 — Department workbooks + executive overview
python3 -I docs/departments/workbook/build_workbooks.py
python3 -I docs/reports/exec_src/build_executive.py

# 2 — Weekly QC plan/reports (per-week HTML + combined archive)
python3 -I docs/qc/reports/weeks/build_html_report.py

# 3 — Reconciled 73-week QC workbook (dump → convert → reconcile → seed)
cd docs/qc/reports/workbook_weeks
python3 -I dump_all_weeks.py > all.json
node convert_all_weeks.js            # writes conv.json
node reconcile_all_weeks.js conv.json
python3 -I make_sections.py
node make_seeded_qc.js               # QC workbook with W41–W50 inside
node make_seeded_all_qc.js           # the full reconciled seeded workbook
cd -

# 4 — 2026 annual + operational reports
python3 -I docs/qc/reports/annual/build_annual_report.py
python3 -I docs/qc/reports/annual/build_ops_report.py
python3 -I docs/qc/reports/annual/build_md_reports.py
node        docs/qc/reports/annual/render_pdf.js

# 5 — 2027 QC Plan, Roadmap & Budget
python3 -I docs/qc/plan2027/make_qc_plan_2027.py docs/qc/plan2027/source/PLAN_Odgleduvanje_2027.1.xlsx
python3 -I docs/qc/plan2027/final/build_final.py
node        docs/qc/plan2027/final/render_pdf.js
```

PDFs for the weekly reports come from `docs/qc/reports/weeks/export_pdf.py`. Confirm the exact
Playwright `NODE_PATH` and the `soffice` path for the host before running the Node/PDF steps.

---

## 6. Conventions & rulings

Authoritative sources: `AGENTS.md` (the app), `CLAUDE.md` (QC tracking/reporting routing),
`docs/qc/reports/REPORTING_METHOD.md` (the full ruling register R0…R25),
`docs/qc/DOCUMENT_CODES.md`.

- **Bilingual** Македонски | English on every visible string, Macedonian first; **decimal commas**
  in Macedonian; abbreviations (QC, HPLC, GMP) and **"in-house"** kept untranslated (R25); people
  named **by role**, never he/she (R12).
- **R24** — in-house tools are "in testing, help tools, outside the QMS, not validated"; never "in
  use/live".
- **R22 / R23** — document codes only from the register; never invented; no Open Brain content in
  any Purely Plant document.
- **R16 / R17** — the weekly report is always light-themed; its PDF is a proper A4 document, not a
  screen dump.
- **R14** — ISO work week Mon→Sun, Europe/Skopje; submitted Friday ≤14:00; the report window runs
  Saturday → Friday.
- **R20** — IT/software work goes **last**, aggregated into one `type='software'` task.
- **MEMO 1** house template for memos (one-pager + presenter's notes + monthly projection).
- **No QP-release commentary** — reports hold QC work; do not frame or score the dev state as a
  regulatory inspector (R0-dev).
- **Delegation rule** (binding, 12.12.2026) — bulk and first-draft work (fixtures, translation
  drafts, summaries, repetitive edits, second-opinion review, coding drafts) goes by default to
  **NVIDIA NIM** models (Kimi via NVIDIA included) with `python3 ops/agent/nim.py`, using the
  `NVIDIA_API` env key; follow `docs/agents/NVIDIA_DELEGATION.md`. Never send credentials or keys;
  delegated output is **untrusted** and is reviewed and tested before use; say in the PR what was
  delegated.

---

## 7. Consolidation with Weekly Weed Flow

- **This repository** (`CoA_TRACK`) is the **department-workbook front end + QC content +
  tracking**.
- **Weekly Weed Flow (WWF)** — GitHub `3p4e/WEEKLY_WEED_FLOW`, cloned locally at
  `/home/user/3p4e/weekly_weed_flow`, and tracked as one of the 14 repos in
  `tracking/config.json`. It is the **backend / web / connector / docengine / qms-creator** side
  (top-level dirs seen in the clone: `backend/`, `web/`, `connector/`, `docengine/`,
  `qms-creator/`, `capture/`, `plans/`, `qc-corrections/`, `tools/`, `ops/`, `tests/`, `docs/`;
  see its own `CLAUDE.md` / `README.md`).
- **Entry points for a merge review** — on this side: `docs/departments/workbook/` (the engine),
  `docs/qc/` (content) and `tracking/`. On the WWF side: `backend/`, `web/`, `docengine/` and
  `qms-creator/`. The aim is one supreme platform for the department's purpose.
- **GitHub:** `https://github.com/3p4e/CoA_TRACK` — the QC platform, 2027 plan/budget, tracking
  and meeting docs were merged in **PR #64** (merge commit `bbd72e6`). Hand this link to the agent
  developing WWF so it can analyse and decide on merging/consolidating.

---

## 8. Open points / to-do

- **Drinking-water sampling** — confirm the **6 sampling locations** (monthly drinking water at
  CPH Kumanovo in the 2027 plan).
- **Indicative 2027 budget lines** — several are indicative and need confirming: MALMED, ISO 17025
  accreditation, some culture media, and methanol / ethanol / TFA in the HPLC consumables line.
- **1.8T lots signing status** — `P060452`, `P060462`, `P060482`, `P060492` unconfirmed;
  `-166` / `-167` not yet signed.
- **CoQ Analysis Master v58** — re-upload to Drive.
- **Open Brain capture** — reconnect the `capture_qc_task` MCP tool (tasks currently fall back to
  the ledger + `tracking/openbrain_pending/`).
- **Memo recipients** — Jason (owner) and Bernard (non-executive director): surnames still needed
  for the MEMO 1 header.
- **Fridge-delivery logbook** — not yet in RAGflow.

---

*End of handover. Keep `docs/qc/reports/REPORTING_METHOD.md` and `docs/qc/DOCUMENT_CODES.md` open
whenever you touch QC content; they override general habits.*
