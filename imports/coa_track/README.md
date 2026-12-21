# CoA_TRACK import — QC HTML workbooks

Reference material imported from `3p4e/CoA_TRACK` (merge commit `bbd72e6`) for the
consolidation review. **Nothing here is wired into the GrowFlow app** — these are
self-contained static HTML files and a handover document, placed here so the
Weekly Weed Flow development can analyse them and decide what to port.

- **Handover (start here):** [`../../docs/HANDOVER_QC_Platform_2026-12-17.md`](../../docs/HANDOVER_QC_Platform_2026-12-17.md)
  — the full map of the CoA_TRACK QC HTML workbook platform, the weekly plan/reports,
  the 2026 reports, the 2027 plan & budget, the tracking system, how to regenerate
  everything, the conventions/rulings, and the consolidation entry points.

## What is here (`html/`)

### `department_workbooks/`
The nine self-contained department workbooks + the executive overview, built from
`template.html` + `src/*.js` + `src/style.css` by `build_workbooks.py` in CoA_TRACK.
Each opens in a browser by itself (no server). Features include the weekly
plan/report, annual/operational reports, the 2027 plan/roadmap/budget with a
plan-acceptance step, the "Blaze" assistant (reads the open page, chat actions,
context-aware suggestions, chats in folders, memory, document search, file ingest,
movable animated mascot, local Whisper speech-to-text), charts, themes, autosave/
backup/export, bilingual Македонски | English.

Status: **help tools, in testing, outside the QMS, not validated** (CoA_TRACK ruling R24).

### `qc_reports/`
Worked QC deliverables produced on the platform:
- `PP_QC_Workbook_2025-W30_2026-W50_reconciled.html` — the reconciled 73-week QC workbook (all 2025–2026 weekly data + the annual/operational/2027-plan tabs).
- `PP_QC_Workbook_2026-W41-W50.html` — the W41–W50 seeded workbook.
- `QC_Plan_Report_2026-W41_to_2026-W50_submission.html`, `QC_Plan_Report_2026-W50.html` — weekly plan/report exports.
- `QC_Annual_Report_2026.html`, `QC_Operational_Report_2026.html` — the 2026 reports.

The source, build scripts, PDFs/DOCX/XLSX, the 2027 plan package and the tracking
system all live in `3p4e/CoA_TRACK` — see the handover document for paths and
commands. The full platform source was intentionally **not** copied here; this
import is the handover + the rendered HTML surfaces for review.
