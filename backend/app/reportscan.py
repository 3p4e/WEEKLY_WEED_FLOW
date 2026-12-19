"""Late department reports — Stage 3 of docs/IMPROVEMENT-PLAN-2026-12.md.

A department's weekly report is submitted on Friday by 14:00, facility time
(ruling R14). Submitted means its first line is signed: the report is locked.

    due_week(now)     the report week whose deadline passed most recently
    late_reports()    the departments that have not submitted it
    run_all(now)      tell each such department's manager, once per week

The scan is called by the scheduler on every tick and is idempotent: a
department that was told about a week (an event `report_late` carrying that
week) is not told again, whatever its inbox looks like. A department is
expected to report when it has weekly register sections and the workbooks
give it three sign-off lines — an organisation that does not use the
registers gets nothing.

The actor is the organisation's system ADMIN profile, as in duescan.py.
"""
from datetime import date, datetime, time, timedelta

from app.api.registers import catalogue, wb_code_of
from app.api.weekwindow import report_window
from app.db import rls, rls_users
from app.duescan import _admin_users
from app.notify import safe_emit
from app.signoff import lines_for, may_sign
from app.worktime import TZ

DEADLINE = time(14, 0)


def deadline_of(saturday: date) -> datetime:
    """Friday 14:00, facility time, of the report week that opens on `saturday`."""
    return datetime.combine(saturday + timedelta(days=6), DEADLINE, tzinfo=TZ)


def due_week(now: datetime) -> date:
    """The Saturday of the report week whose deadline passed most recently."""
    local = now.astimezone(TZ)
    sat, _fri = report_window(local.date())
    return sat if local >= deadline_of(sat) else sat - timedelta(days=7)


async def late_reports(c, saturday: date) -> list[dict]:
    """The reporting departments with no submitted report for the week."""
    depts = await c.fetch(
        "SELECT d.id, d.code, d.name, d.name_mk, w.id AS document_id, w.status"
        " FROM departments d LEFT JOIN weekly_documents w"
        "   ON w.department_id = d.id AND w.kind = 'report' AND w.week_start = $1"
        " WHERE EXISTS (SELECT 1 FROM department_sections s"
        "               WHERE s.department_id = d.id AND s.mode = 'weekly' AND s.is_active)"
        " ORDER BY d.name", saturday)
    cat = catalogue()["departments"]
    out = []
    for d in depts:
        lines = lines_for((cat.get(wb_code_of(d["code"]) or "") or {}).get("sign"))
        if lines and d["status"] != "locked":
            out.append({"department_id": str(d["id"]), "code": d["code"], "name": d["name"],
                        "name_mk": d["name_mk"], "status": d["status"] or "none",
                        "document_id": str(d["document_id"]) if d["document_id"] else None,
                        "prepared": lines[0]})
    return out


async def run_for_org(admin: dict, now: datetime) -> int:
    saturday = due_week(now)
    week = saturday.isoformat()
    told = 0
    async with rls(admin) as c:
        late = await late_reports(c, saturday)
        if not late:
            return 0
        already = {r["object_id"] for r in await c.fetch(
            "SELECT object_id FROM events WHERE verb='report_late' AND params->>'week_start' = $1", week)}
        async with rls_users(admin) as uc:
            profs = [dict(p) for p in await uc.fetch(
                "SELECT id, role, department_id FROM profiles"
                " WHERE org_id=$1 AND is_deleted=false AND is_active=true", admin["org_id"])]
        for d in late:
            if d["department_id"] in already:
                continue
            rcpts = [(str(p["id"]), "report") for p in profs
                     if may_sign(p, d["prepared"], d["code"], d["department_id"])[0]]
            await safe_emit(c, admin, verb="report_late", object_type="department",
                            object_id=d["department_id"], recipients=rcpts,
                            department_id=d["department_id"],
                            params={"week_start": week, "department": d["code"],
                                    "deadline": deadline_of(saturday).strftime("%Y-%m-%d %H:%M")})
            told += 1
    return told


async def run_all(now: datetime) -> int:
    total = 0
    for admin in await _admin_users():
        total += await run_for_org(admin, now)
    return total
