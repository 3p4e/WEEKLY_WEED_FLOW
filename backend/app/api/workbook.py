"""Department-workbook import — Phase 1 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

The department workbooks (single-file HTML, one per department, built in
CoA_TRACK) export two JSON formats:

  * ``pp-weekly-dept/2`` — one department-week: tasks (already normalised by
    the workbook's ``cleanT`` to WWF's status enum, with an ``external_ref`` of
    ``pp-wb:<code>:<id>``), registers, issues, highlights, signatures;
  * ``pp-dept-annual/1`` — one department-year: weekly summary rows and the
    annual / operational / plan-roadmap-budget sections.

POST /workbook/import takes either file as-is. Tasks are handed to the
capture pipeline (``capture.import_capture``), so they get exactly the same
validation, department scoping, idempotency on external_ref and forward-only
status movement as every other import. The whole file is archived in
``workbook_imports`` so nothing the workbook holds is lost before the later
phases give it its own tables.

Replacement follows the workbook executive's ``mayReplace`` rule: an older
``generated`` never replaces a newer file, and a draft does not replace a
submitted one — or a file with no ``generated`` stamp replace anything — unless
the caller passes ``force=true``.
"""
import re
from datetime import date, datetime

from fastapi import APIRouter, Body, Depends, HTTPException, Query

from app.api.capture import (
    _STATUSES, _TYPES, CapturePayload, CaptureSubtask, CaptureTask, import_capture,
)
from app.api.registers import apply_weekly_payload, apply_year_payload, sync_department_sections, wb_code_of, week_locked
from app.db import rls
from app.deps import dept_scope, require_role, uuid_or_422
from app.roles import ADMIN, ELEVATED_ROLES
from app.workbook_departments import DEPT_ALIASES, WORKBOOK_DEPARTMENTS

router = APIRouter(prefix="/workbook", tags=["workbook"])

WEEKLY = "pp-weekly-dept/2"
ANNUAL = "pp-dept-annual/1"
FORMATS = (WEEKLY, ANNUAL)

# Workbook department code -> WWF department code (decision D1: WWF keeps its
# codes, adds qp and procurement). A code that resolves but whose department
# the org has not created imports without a department; the file is still
# archived.

# Workbook priority scale is high / normal / low.
_PRIORITY_MAP = {"high": "high", "normal": "medium", "medium": "medium", "low": "low",
                 "critical": "critical"}

# English-half keywords of the workbook type labels -> WWF task_type. Order
# matters: the first match wins ("Deviation / OOS" is CAPA work, not a document).
_TYPE_KEYWORDS = (
    (("capa", "deviation", "oos", "complaint", "recall"), "capa"),
    (("sop",), "sop"),
    (("validation", "qualification", "calibration", "stability"), "validation"),
    (("laboratory", "lab"), "lab"),
    (("document", "certificate", "certification", "pqr", "change control"), "document"),
    (("meeting",), "meeting"),
    (("training", "purchas", "order", "quote", "payment", "supplier", "regulatory",
      "inspection", "audit", "inventory"), "admin"),
)


def _dept_code(payload: dict) -> str:
    d = payload.get("department")
    code = d.get("code") if isinstance(d, dict) else d
    if not isinstance(code, str) or not code.strip():
        raise HTTPException(422, "department code missing from the workbook file")
    return code.strip().lower()


def _period_key(fmt: str, payload: dict) -> str:
    if fmt == WEEKLY:
        week = payload.get("week")
        key = week.get("key") if isinstance(week, dict) else week
        if not isinstance(key, str) or not key.strip():
            raise HTTPException(422, "week.key missing from the weekly workbook file")
        return key.strip()
    year = payload.get("year")
    if not isinstance(year, (int, str)) or not str(year).strip():
        raise HTTPException(422, "year missing from the annual workbook file")
    return str(year).strip()


def _type(label) -> tuple[str, str | None]:
    """A workbook task type ("SOP / документ | SOP / document") -> (WWF task_type,
    the label's English half, kept as a tag so nothing is lost).

    Workbook types are per-department bilingual labels configured in
    build_workbooks.py; WWF's task_type is a fixed eight-value enum. Map by
    keyword on the English half, fall back to 'other'."""
    if not isinstance(label, str) or not label.strip():
        return "other", None
    label = label.strip()
    if label.lower() in _TYPES:
        return label.lower(), None
    en_half = label.split("|")[-1].strip()
    low = en_half.lower()
    for keys, wwf in _TYPE_KEYWORDS:
        if any(k in low for k in keys):
            return wwf, en_half
    return "other", en_half


def _generated(payload: dict) -> datetime | None:
    # Only `generated` is a timestamp — the annual file's `calculated` is the
    # derived-figures object, not a time.
    raw = payload.get("generated")
    if not isinstance(raw, str):
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None


def _date(v) -> date | None:
    if not isinstance(v, str) or len(v) < 10:
        return None
    try:
        return date.fromisoformat(v[:10])
    except ValueError:
        return None


def _str_list(v) -> list[str]:
    if isinstance(v, str):
        v = [p.strip() for p in v.split(",")]
    if not isinstance(v, list):
        return []
    return [str(x).strip() for x in v if str(x).strip()][:64]


def _capture_task(t: dict, wwf_dept: str | None, fallback_done: date | None) -> CaptureTask | None:
    """One workbook task (cleanT shape) -> one wwf-capture/v2 task.

    Returns None when the row cannot be keyed (no external_ref or title)."""
    ref, title = t.get("external_ref"), t.get("title")
    if not isinstance(ref, str) or not ref.strip() or not isinstance(title, str) or not title.strip():
        return None
    status = t.get("status") if t.get("status") in _STATUSES else "pending"
    priority = _PRIORITY_MAP.get(str(t.get("priority") or "").lower())
    task_type, type_label = _type(t.get("task_type"))
    tags = _str_list(t.get("tags"))
    if type_label and type_label not in tags:
        tags.append(type_label[:64])
    desc = t.get("description") if isinstance(t.get("description"), str) else None
    why = t.get("why") if isinstance(t.get("why"), str) and t.get("why").strip() else None
    if why:
        desc = f"{desc}\n\nWhy: {why}" if desc else f"Why: {why}"
    completed = _date(t.get("completed_date"))
    if status == "completed" and completed is None:
        completed = _date(t.get("due_date")) or fallback_done
    subtasks = []
    for item in t.get("checklist") or []:
        if isinstance(item, dict) and isinstance(item.get("text"), str) and item["text"].strip():
            subtasks.append(CaptureSubtask(title=item["text"].strip()[:500],
                                           status="completed" if item.get("done") else "pending"))
    return CaptureTask(
        external_ref=ref.strip(),
        title=title.strip(),
        description=desc,
        status=status,
        priority=priority,
        task_type=task_type,
        reference_code=t.get("reference_code") or None,
        department=wwf_dept,
        tags=tags[:64],
        week_start=_date(t.get("week_start")),
        due_date=_date(t.get("due_date")),
        completed_date=completed,
        outcome=t.get("outcome") or None,
        blocker_reason=t.get("blocker_reason") or None,
        subtasks=subtasks[:200],
    )


def _weekly_tasks(payload: dict, wwf_dept: str | None) -> list[CaptureTask]:
    planner = payload.get("planner") if isinstance(payload.get("planner"), dict) else {}
    week = payload.get("week") if isinstance(payload.get("week"), dict) else {}
    report = week.get("report") if isinstance(week.get("report"), dict) else {}
    fallback_done = _date(report.get("to"))
    out, seen = [], set()
    for bucket in ("this_week", "next_week"):
        for t in planner.get(bucket) or []:
            if not isinstance(t, dict):
                continue
            ct = _capture_task(t, wwf_dept, fallback_done)
            # `next_week` rows are plan lines with no stable id (the workbook
            # gives them no external_ref), so they are skipped here — importing
            # them would duplicate on every re-import. They stay in the
            # archived payload; they become tasks when next week's file lists
            # them under this_week. The seen-set guards a hand-edited file
            # that repeats a ref.
            if ct is not None and ct.external_ref not in seen:
                seen.add(ct.external_ref)
                out.append(ct)
    return out[:1000]


@router.post("/import")
async def import_workbook(payload: dict = Body(...),
                          force: bool = Query(False),
                          actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    fmt = payload.get("format")
    if fmt not in FORMATS:
        raise HTTPException(422, f"unsupported workbook format '{fmt}'; expected one of {list(FORMATS)}")
    code = _dept_code(payload)
    period = _period_key(fmt, payload)
    generated = _generated(payload)
    status = payload.get("status") if payload.get("status") in ("draft", "submitted") else (
        "submitted" if payload.get("submitted") else "draft")

    async with rls(actor) as c:
        dept_rows = await c.fetch("SELECT id, code FROM departments")
    depts = {r["code"]: r["id"] for r in dept_rows}
    wwf_dept = DEPT_ALIASES.get(code)
    dept_id = depts.get(wwf_dept) if wwf_dept else None

    # A dept-scoped manager files only their own department's workbook.
    scope = dept_scope(actor)
    if scope and (dept_id is None or str(dept_id) != scope):
        raise HTTPException(403, f"department '{code}' is outside your department scope")

    async with rls(actor) as c:
        prev = await c.fetchrow(
            "SELECT id, status, generated_at FROM workbook_imports"
            " WHERE org_id=$1 AND format=$2 AND dept_code=$3 AND period_key=$4",
            actor["org_id"], fmt, code, period)
    if prev is not None and not force:
        if generated is None or prev["generated_at"] is None:
            raise HTTPException(409, "this period is already imported and one of the files has no"
                                     " 'generated' time; re-send with force=true to replace it")
        if generated < prev["generated_at"]:
            raise HTTPException(409, "an older file cannot replace a newer import of the same period")
        if prev["status"] == "submitted" and status == "draft":
            raise HTTPException(409, "a draft cannot replace a submitted import; re-send with"
                                     " force=true to replace it")

    result = {"created": 0, "updated": 0, "sessions_added": 0, "skipped": []}
    if fmt == WEEKLY:
        tasks = _weekly_tasks(payload, wwf_dept)
        if tasks:
            result = await import_capture(
                CapturePayload(session_meta={"source": "pp-workbook", "format": fmt,
                                             "department": code, "period": period},
                               tasks=tasks),
                actor)

    async with rls(actor) as c:
        row = await c.fetchrow(
            "INSERT INTO workbook_imports(org_id, format, dept_code, department_id, period_key,"
            " status, generated_at, payload, tasks_created, tasks_updated, tasks_skipped, imported_by)"
            " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)"
            " ON CONFLICT (org_id, format, dept_code, period_key) DO UPDATE SET"
            "   department_id=EXCLUDED.department_id, status=EXCLUDED.status,"
            "   generated_at=EXCLUDED.generated_at, payload=EXCLUDED.payload,"
            "   tasks_created=EXCLUDED.tasks_created, tasks_updated=EXCLUDED.tasks_updated,"
            "   tasks_skipped=EXCLUDED.tasks_skipped, imported_by=EXCLUDED.imported_by,"
            "   replaced_count=workbook_imports.replaced_count+1, updated_at=now()"
            " RETURNING id, replaced_count",
            actor["org_id"], fmt, code, dept_id, period, status, generated, payload,
            result["created"], result["updated"], len(result["skipped"]), actor["id"])

        # Phase 3: the week's registers, key points, issues and next-week plan
        # lines go into register_rows (the department's sections are seeded
        # from the catalogue first). A locked week is the submitted record and
        # is not rewritten; the file stays archived either way.
        registers = None
        if fmt == ANNUAL and dept_id is not None and re.match(r"^\d{4}$", period):
            wb = wb_code_of(wwf_dept) or code
            await sync_department_sections(c, actor["org_id"], dept_id, wb)
            registers = await apply_year_payload(c, actor["org_id"], dept_id, wb, period, payload, actor["id"])
        if fmt == WEEKLY and dept_id is not None and re.match(r"^\d{4}-W\d{2}$", period):
            if await week_locked(c, dept_id, period):
                registers = {"rows": 0, "unknown_sections": [], "locked": True}
            else:
                await sync_department_sections(c, actor["org_id"], dept_id, wb_code_of(wwf_dept) or code)
                registers = await apply_weekly_payload(c, actor["org_id"], dept_id, period, payload,
                                                       actor["id"])

    return {
        "id": str(row["id"]),
        "format": fmt,
        "department": code,
        "wwf_department": wwf_dept if dept_id else None,
        "period": period,
        "status": status,
        "replaced": row["replaced_count"] > 0,
        "tasks": {"created": result["created"], "updated": result["updated"],
                  "skipped": result["skipped"]},
        "registers": registers,
    }


_LIST_COLS = ("id, format, dept_code, department_id, period_key, status, generated_at,"
              " tasks_created, tasks_updated, tasks_skipped, replaced_count, imported_by,"
              " created_at, updated_at")


@router.get("/imports")
async def list_imports(format: str | None = Query(None),
                       department: str | None = Query(None),
                       period: str | None = Query(None),
                       actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    where, args = ["org_id=$1"], [actor["org_id"]]
    for col, val in (("format", format), ("dept_code", department), ("period_key", period)):
        if val:
            args.append(val)
            where.append(f"{col}=${len(args)}")
    scope = dept_scope(actor)
    if scope:
        args.append(scope)
        where.append(f"department_id=${len(args)}::uuid")
    async with rls(actor) as c:
        rows = await c.fetch(
            f"SELECT {_LIST_COLS} FROM workbook_imports WHERE {' AND '.join(where)}"
            " ORDER BY period_key DESC, dept_code", *args)
    return [dict(r) for r in rows]


@router.get("/imports/{import_id}")
async def get_import(import_id: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    uuid_or_422(import_id, "import id must be a uuid")
    async with rls(actor) as c:
        row = await c.fetchrow(f"SELECT {_LIST_COLS}, payload FROM workbook_imports WHERE id=$1",
                               import_id)
    scope = dept_scope(actor)
    if row is None or (scope and str(row["department_id"]) != scope):
        raise HTTPException(404, "Not found")
    return dict(row)


@router.get("/departments")
async def workbook_departments(actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """The nine workbook departments, their WWF codes and whether this org has
    each one — what a workbook file's department resolves to on import."""
    async with rls(actor) as c:
        have = {r["code"]: r for r in await c.fetch(
            "SELECT id, code, name, name_mk, is_active FROM departments")}
    out = []
    for wb, wwf, en, mk in WORKBOOK_DEPARTMENTS:
        row = have.get(wwf)
        out.append({"workbook_code": wb, "code": wwf, "name": en, "name_mk": mk,
                    "department_id": str(row["id"]) if row else None,
                    "org_name": row["name"] if row else None,
                    "active": bool(row and row["is_active"])})
    return out


@router.post("/departments/sync")
async def sync_workbook_departments(align_names: bool = Query(False),
                                    actor: dict = Depends(require_role(ADMIN))):
    """ADMIN-only, idempotent: create every workbook department this org lacks
    (under WWF's code). With align_names=true, also set existing departments'
    display names to the workbooks' names; codes are never changed (D1)."""
    created, renamed = [], []
    async with rls(actor) as c:
        for _wb, wwf, en, mk in WORKBOOK_DEPARTMENTS:
            row = await c.fetchrow(
                "INSERT INTO departments(org_id, code, name, name_mk) VALUES ($1,$2,$3,$4)"
                " ON CONFLICT (org_id, code) DO NOTHING RETURNING id",
                actor["org_id"], wwf, en, mk)
            if row is not None:
                created.append(wwf)
            elif align_names:
                done = await c.fetchval(
                    "UPDATE departments SET name=$2, name_mk=$3, updated_at=now()"
                    " WHERE code=$1 AND (name IS DISTINCT FROM $2 OR name_mk IS DISTINCT FROM $3)"
                    " RETURNING code", wwf, en, mk)
                if done:
                    renamed.append(wwf)
    return {"created": created, "renamed": renamed}
