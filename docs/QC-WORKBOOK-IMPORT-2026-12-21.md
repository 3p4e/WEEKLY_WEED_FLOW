# QC department workbook imported into production, 2026-12-21

The owner asked for the QC manager's account to be seeded with the real data from the 2026 weekly plan and
report documents. The complete QC workbook turned out to be the better source: it holds every week, and WWF
already imports the workbook's own export formats.

## Source
- `3p4e/CoA_TRACK`, branch `claude/letta-kvm4-connectivity-Bb49s`, folder `docs/qc/reports/workbook_weeks/`:
  `PP_QC_Workbook_2025-W30_2026-W50_reconciled.html` (73 weeks, the 2026 annual report, the 2026
  operational report and the 2027 plan) and `RECONCILIATION_LOG_2025-W30_2026-W50.md`.
- **The workbook was last changed on 21.12, before later edits.** It has no week 51, and it does not
  include the corrected deviation counts or the three occurrence memos of 21.12. Re-import after the
  workbook is rebuilt (see "Re-running").

## How
1. The workbook was opened headless and its **own exporters** were called: `mgmtJSON()` for each week
   (`pp-weekly-dept/2`) and `annualJSON()` for the year documents (`pp-dept-annual/1`). Nothing was
   re-implemented. W50 was checked against the file the workbook made on 18.12: identical except the
   "overdue" flag, which depends on the run date, and one register row that the reconciliation log lists as added.
2. Both databases were dumped and verified first (`/opt/wwf-deploy/snapshots-qcimport-202612212005`).
3. One week was imported as a trial and checked, then all 73 weeks and the year documents, through
   `backend/scripts/import_workbook_as.py`. It calls `app.api.workbook.import_workbook`, the code behind
   `POST /workbook/import`, inside the backend container, **as the QC manager's real profile (`qcm_bn`)**, so
   every row is attributed to that account and department scope applies. (The session has no password for
   that account, and none was asked for.)

## Result (checked against the files)
| | Files | Database |
|---|---|---|
| Tasks | 627 | 627 (404 completed, 220 ongoing, 2 stuck, 1 pending) |
| Weekly register rows (key points, tests, CoQ, deviations, issues, next-week lines) | 1,171 | 1,171 |
| Year-document rows (annual, operational, plan 2027) | 384 | 384 |
| Archived imports | 74 | 74 |

- Every imported task is owned by `qcm_bn`.
- Imports are idempotent: tasks match on `pp-wb:qc:<id>` and a period is replaced, not duplicated.
- **223 imported tasks are open and past their due dates** (179 from before October). The workbook itself
  lists them as open, so the QC manager's "past their date" count will be high until they are reviewed or closed.

## Re-running
Copy the exports into the backend container and run
`python /tmp/import_workbook_as.py qcm_bn /tmp/dir 'week_*.json' 'annual_*.json'` from `/app` with `PYTHONPATH=/app`.
A newer `generated` time replaces a period; an older file is refused (HTTP 409).

## Seen on the way (not changed)
- The production backend runs with `PASSWORD_MIN_LENGTH=1` and `PASSWORD_POLICY_OVERRIDE` set. It warns at
  startup that this is below the floor of 12 and that the login is internet-facing. Owner's configuration (`app.env`).
