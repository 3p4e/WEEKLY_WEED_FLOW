"""This week for the person signed in — Stage 3 of
docs/IMPROVEMENT-PLAN-2026-12.md (organise around the person's day).

One call answers what a person otherwise collects from four screens:

    GET /me/week
        tasks       my open tasks that are overdue, blocked, or due today
        signatures  the reports waiting for a line I may sign (managers)
        report      my department's report of this week as four steps —
                    fill, prepared, reviewed, approved — with who signed and
                    which step is next (department managers)

It reads only; every action still happens on the screen that owns it
(registers, the report, sign-off). The week is the R14 report week
(Saturday → Friday) on the facility calendar.
"""
from datetime import timedelta

from fastapi import APIRouter, Depends

from app.api.registers import catalogue, wb_code_of, week_key
from app.api.signoffs import _active, _doc_and_lines, inbox
from app.api.weekwindow import report_window
from app.db import rls
from app.deps import dept_scope, require_password_set
from app.roles import ELEVATED_ROLES
from app.signoff import STEPS, lines_for, may_sign, next_step
from app.worktime import facility_today

router = APIRouter(tags=["my week"])

_MINE = ("(t.user_id = $1 OR EXISTS (SELECT 1 FROM task_assignees a"
         " WHERE a.task_id = t.id AND a.user_id = $1))")


async def _tasks(c, user: dict, today) -> dict:
    row = await c.fetchrow(
        "SELECT count(*) FILTER (WHERE t.due_date < $2 AND t.status NOT IN ('completed','postponed')) AS overdue,"
        "       count(*) FILTER (WHERE t.status = 'stuck') AS blocked,"
        "       count(*) FILTER (WHERE t.due_date = $2 AND t.status NOT IN ('completed','postponed')) AS due_today"
        f" FROM tasks t WHERE t.is_deleted = false AND t.is_archived = false AND {_MINE}",
        user["id"], today)
    return {"overdue": row["overdue"], "blocked": row["blocked"], "due_today": row["due_today"]}


async def _report(c, user: dict, sat) -> dict | None:
    """The four steps of my department's report of the week."""
    dept_id = dept_scope(user)
    if dept_id is None:
        return None
    period = week_key(sat + timedelta(days=2))
    rows = await c.fetchval(
        "SELECT count(*) FROM register_rows r JOIN department_sections s ON s.id = r.section_id"
        " WHERE r.department_id=$1 AND r.period_key=$2 AND s.mode='weekly'", dept_id, period)
    doc_id = await c.fetchval(
        "SELECT id FROM weekly_documents WHERE kind='report' AND department_id=$1 AND week_start=$2",
        dept_id, sat)
    out = {"department_id": dept_id, "period": period, "document_id": None, "status": "none",
           "rows": rows, "steps": None, "next": None, "mine": False}
    if doc_id is None:
        # not compiled yet: the lines the report will have, so the week reads as all its steps
        code = await c.fetchval("SELECT code FROM departments WHERE id=$1", dept_id)
        cfg = catalogue()["departments"].get(wb_code_of(code) or "")
        lines = lines_for(cfg.get("sign")) if cfg else None
        if lines:
            out["steps"] = [{"step": ln["step"], "label": ln["label"], "signed_by": None, "signed_at": None}
                            for ln in lines]
        return out
    doc, lines = await _doc_and_lines(c, doc_id)
    out.update(document_id=str(doc_id), status=doc["status"])
    if not lines:                       # a department with a single lock: draft, then locked
        return out
    active = await _active(c, doc_id)
    signed_by_me = any(str(s["signer_id"]) == str(user["id"]) for s in active.values())
    nxt = next_step(active)
    steps = []
    for ln in lines:
        s = active.get(ln["step"])
        steps.append({"step": ln["step"], "label": ln["label"],
                      "signed_by": s["signer_name"] if s else None,
                      "signed_at": s["signed_at"].isoformat() if s else None})
    line = next((ln for ln in lines if ln["step"] == nxt), None)
    out.update(steps=steps, next=nxt, mine=bool(
        line and not signed_by_me and may_sign(user, line, doc["dept_code"], str(doc["department_id"]))[0]))
    return out


@router.get("/me/week")
async def my_week(user: dict = Depends(require_password_set)):
    today = facility_today()
    sat, fri = report_window(today)
    elevated = user["role"] in ELEVATED_ROLES
    async with rls(user) as c:
        tasks = await _tasks(c, user, today)
        report = await _report(c, user, sat) if elevated else None
    signatures = await inbox(user) if elevated else []
    return {"today": today.isoformat(), "week_start": sat.isoformat(), "deadline": fri.isoformat(),
            "tasks": tasks, "signatures": signatures, "report": report, "steps": list(STEPS)}
