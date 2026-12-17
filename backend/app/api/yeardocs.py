"""Year documents — Phase 5 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

The department workbooks keep three year documents per department — the
annual report, the operational report and the plan / roadmap / budget for
the next year — plus Cultivation's annual cultivation plan and Production's
drying and processing plan. Their sections are already in WWF (Phase 3:
department_sections, modes annual / ops / plan / cplan / dplan; rows in
register_rows with the year as the period). This module adds what the
workbooks compute rather than store, done on the server from WWF's own data:

    GET  /registers/{department}/{year}/calculated
         method   — how the figures were calculated: entries, distinct tasks,
                    weeks with and without entries
         bytype   — work by type (entries, completed, share)
         bymonth  — work by month (month of the ISO week's Thursday)
         devsum   — every weekly register of the year: items, closed, open
         gantt    — the plan's roadmap by month of the next year
         sums     — budget sums (MKD, ≈EUR, incl. VAT, open lines)
         risks    — the automatic risk level where none is given
    POST /registers/{department}/{year}/fill/unfinished   roadmap ← unfinished tasks + open issues
    POST /registers/{department}/{year}/fill/workload     workload ← this year's figures
    POST /registers/{department}/{year}/accept-plan       the roadmap → planned tasks of next year

The rules follow the workbook engine (CoA_TRACK template.html AUTO / sumInfo /
riskLevel / planPopulate); the inventory is docs/WORKBOOK-FEATURE-INVENTORY-2026-12.md
§1.9–1.13. "Entries" are WWF tasks of the department with their week in the
year — a WWF task is one record across weeks, where a workbook copies it into
every week it is carried, so entries and distinct tasks are the same count here.
"""
import re
from collections import Counter, defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException

from app.api.capture import CapturePayload, CaptureTask, import_capture
from app.api.registers import _amount, _department, _sections, catalogue, is_open, wb_code_of
from app.db import rls
from app.deps import require_role
from app.roles import ELEVATED_ROLES
from app.worktime import facility_today

router = APIRouter(prefix="/registers", tags=["year documents"])

_YEAR = re.compile(r"^\d{4}$")
MONTHS_EN = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
MONTHS_MK = ("Јан", "Фев", "Мар", "Апр", "Мај", "Јун", "Јул", "Авг", "Сеп", "Окт", "Ное", "Дек")
_LIK = {"ниска": 1, "low": 1, "средна": 2, "medium": 2, "висока": 3, "high": 3}
_LEVEL = {1: "Ниска | Low", 2: "Средна | Medium", 3: "Висока | High"}


def _year(year: str) -> int:
    if not _YEAR.match(year or ""):
        raise HTTPException(422, "the period of a year document is a year like 2026")
    return int(year)


def _wk(d: date) -> str:
    y, w, _ = d.isocalendar()
    return f"{y}-W{w:02d}"


def _thursday(d: date) -> date:
    return d - timedelta(days=d.weekday()) + timedelta(days=3)


def risk_level(lik, imp) -> str | None:
    """The workbook's riskLevel: product of 1..3 scores; ≥6 High, ≥3 Medium, else Low."""
    def score(v):
        t = str(v or "").lower()
        return next((n for k, n in _LIK.items() if k in t), None)
    a, b = score(lik), score(imp)
    if a is None or b is None:
        return None
    p = a * b
    return _LEVEL[3] if p >= 6 else _LEVEL[2] if p >= 3 else _LEVEL[1]


def budget_sum(rows: list[dict], field: str, eur: float, vat: float) -> dict:
    total, open_lines = 0.0, 0
    for r in rows:
        v = str((r.get("data") or {}).get(field) or "").strip()
        try:
            total += _amount(re.sub(r"(?i)\s*(ден|мкд|mkd)\.?$", "", v)) if v else 0.0
            if not v:
                open_lines += 1
        except ValueError:
            open_lines += 1
    return {"total_mkd": round(total, 2), "total_eur": round(total / eur, 2) if eur else None,
            "total_mkd_incl_vat": round(total * (1 + vat / 100), 2), "open_lines": open_lines,
            "eur_rate": eur, "vat_pct": vat}


async def _year_tasks(c, dept_id, y: int) -> list:
    """The department's tasks whose week falls in the ISO year (or, with no
    week, that were created in it)."""
    rows = await c.fetch(
        "SELECT id, title, status, task_type, week_start, due_date, completed_date, outcome,"
        "       blocker_reason, created_at"
        " FROM tasks WHERE department_id=$1 AND NOT is_deleted AND parent_id IS NULL", dept_id)
    out = []
    for r in rows:
        d = r["week_start"] or r["created_at"].date()
        if d.isocalendar()[0] == y:
            out.append(r)
    return out


async def _weekly_rows(c, dept_id, y: int) -> dict:
    """section -> [rows] of every weekly register of the year (latest version
    of each row: the workbook's `src || id`, here the row_ref)."""
    secs = {s["id"]: s for s in await _sections(c, dept_id, "weekly") if s["kind"] == "table"}
    rows = await c.fetch(
        "SELECT section_id, period_key, row_ref, data FROM register_rows"
        " WHERE department_id=$1 AND period_key LIKE $2 ORDER BY period_key",
        dept_id, f"{y}-W%")
    latest: dict = defaultdict(dict)
    for r in rows:
        if r["section_id"] in secs:
            latest[r["section_id"]][r["row_ref"]] = r
    return {sid: (secs[sid], list(v.values())) for sid, v in latest.items()}


async def calculate(c, dept, y: int) -> dict:
    tasks = await _year_tasks(c, dept["id"], y)
    done = [t for t in tasks if t["status"] == "completed"]

    # method
    weeks = sorted({_wk(t["week_start"]) for t in tasks if t["week_start"]})
    reg_weeks = await c.fetch(
        "SELECT DISTINCT period_key FROM register_rows WHERE department_id=$1 AND period_key LIKE $2",
        dept["id"], f"{y}-W%")
    weeks = sorted(set(weeks) | {r["period_key"] for r in reg_weeks})
    last_week = date(y, 12, 28).isocalendar()[1]
    today = facility_today()
    upto = last_week if today.isocalendar()[0] > y else (today.isocalendar()[1] if today.isocalendar()[0] == y else 0)
    have = {int(w.split("-W")[1]) for w in weeks}
    missing = [n for n in range(1, upto + 1) if n not in have]
    method = {"entries": len(tasks), "distinct_tasks": len(tasks), "completed": len(done),
              "weeks_with_entries": len(weeks),
              "first_week": weeks[0] if weeks else None, "last_week": weeks[-1] if weeks else None,
              "weeks_without_entries": missing}

    # bytype
    cnt, cdone = Counter(t["task_type"] or "other" for t in tasks), Counter(t["task_type"] or "other" for t in done)
    bytype = [{"type": k, "entries": n, "completed": cdone[k],
               "share_pct": round(100 * n / len(tasks), 1) if tasks else 0}
              for k, n in cnt.most_common()]

    # bymonth — the month of the ISO week's Thursday
    bm = {m: {"month": m, "en": MONTHS_EN[m - 1], "mk": MONTHS_MK[m - 1], "entries": 0, "completed": 0,
              "ongoing_or_planned": 0, "blocked": 0} for m in range(1, 13)}
    for t in tasks:
        d = t["week_start"] or t["created_at"].date()
        th = _thursday(d)
        if th.year != y:
            continue
        b = bm[th.month]
        b["entries"] += 1
        if t["status"] == "completed":
            b["completed"] += 1
        elif t["status"] == "stuck":
            b["blocked"] += 1
        elif t["status"] in ("pending", "ongoing", "review"):
            b["ongoing_or_planned"] += 1
    bymonth = list(bm.values())

    # devsum — every weekly register of the year
    devsum = []
    for _sid, (sec, rows) in (await _weekly_rows(c, dept["id"], y)).items():
        if sec["section_key"] in ("key", "next"):
            continue
        has_status = any(isinstance(f, dict) and f.get("k") == "status" for f in (sec["definition"] or {}).get("fields", []))
        closed = sum(1 for r in rows if not is_open(sec, r["data"])) if has_status else None
        entry = {"register": sec["section_key"], "title": sec["title"], "title_mk": sec["title_mk"],
                 "items": len(rows), "closed": closed,
                 "open": (len(rows) - closed) if has_status else None}
        kinds = Counter(str((r["data"] or {}).get("kind") or "") for r in rows if (r["data"] or {}).get("kind"))
        if kinds:
            entry["by_kind"] = [{"kind": k, "items": n} for k, n in kinds.most_common()]
        devsum.append(entry)

    # plan-year sections: the roadmap gantt, sums, risk levels
    plan_rows: dict = defaultdict(list)
    sec_by_key = {}
    for mode in ("ops", "plan"):
        for s in await _sections(c, dept["id"], mode):
            sec_by_key[(mode, s["section_key"])] = s
    rows = await c.fetch(
        "SELECT r.id, r.data, s.mode, s.section_key FROM register_rows r JOIN department_sections s"
        " ON s.id = r.section_id WHERE r.department_id=$1 AND r.period_key=$2"
        " AND s.mode IN ('ops','plan') ORDER BY r.position, r.created_at", dept["id"], str(y))
    for r in rows:
        plan_rows[(r["mode"], r["section_key"])].append({"id": str(r["id"]), "data": r["data"]})

    gantt = []
    for r in plan_rows[("plan", "roadmap")]:
        d = r["data"] or {}
        cells = [""] * 12
        try:
            s = date.fromisoformat(d["start"]) if d.get("start") else None
            e = date.fromisoformat(d["end"]) if d.get("end") else None
        except ValueError:
            s = e = None
        for m in range(1, 13):
            first, last = date(y + 1, m, 1), (date(y + 1, m + 1, 1) if m < 12 else date(y + 2, 1, 1)) - timedelta(days=1)
            if s and e and s <= last and e >= first:
                cells[m - 1] = "■"
            if e and e.year == y + 1 and e.month == m:
                cells[m - 1] = "◆"
        gantt.append({"row_id": r["id"], "milestone": d.get("ms") or "", "months": cells})

    wb = wb_code_of(dept["code"])
    cfg = catalogue()["departments"].get(wb) if wb else {}
    eur, vat = float((cfg or {}).get("eur") or 61.5), float((cfg or {}).get("vat") or 18)
    sums = {}
    for (mode, key), s in sec_by_key.items():
        f = (s["definition"] or {}).get("sum")
        if f:
            sums[f"{mode}.{key}"] = budget_sum(plan_rows[(mode, key)], f, eur, vat)

    risks = {r["id"]: risk_level((r["data"] or {}).get("lik"), (r["data"] or {}).get("imp"))
             for r in plan_rows[("plan", "risks")] if not str((r["data"] or {}).get("level") or "").strip()}

    from app.api.plans import plan_calc          # Cultivation's and Production's plan calculators
    return {"year": y, "plan_year": y + 1, "method": method, "bytype": bytype, "bymonth": bymonth,
            "devsum": devsum, "gantt": gantt, "sums": sums, "risks": risks, "plan": await plan_calc(c, dept, y)}


@router.get("/{department_id}/{year}/calculated")
async def calculated(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        return await calculate(c, dept, y)


async def _plan_section(c, dept_id, key: str):
    s = next((s for s in await _sections(c, dept_id, "plan") if s["section_key"] == key), None)
    if s is None:
        raise HTTPException(409, f"this department has no '{key}' plan section — sync the sections first")
    return s


async def _put(c, actor, sec, dept_id, period: str, ref: str, data: dict, pos: int, update: bool) -> bool:
    sql = ("INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref,"
           " position, data, source, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'app',$8,$8)"
           " ON CONFLICT (org_id, section_id, period_key, row_ref) DO ")
    sql += ("UPDATE SET data = register_rows.data || EXCLUDED.data, updated_by=EXCLUDED.updated_by,"
            " updated_at=now() RETURNING (xmax = 0)") if update else "NOTHING RETURNING true"
    return bool(await c.fetchval(sql, actor["org_id"], sec["id"], dept_id, period,
                                 ref, pos, data, actor["id"]))


@router.post("/{department_id}/{year}/fill/unfinished")
async def fill_unfinished(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """The plan's roadmap ← every unfinished task of the year and every open
    issue (the workbook's `fill: "unfinished"`). Rows already there are kept
    as they are — a filled row is a starting point the department edits."""
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        sec = await _plan_section(c, dept["id"], "roadmap")
        pos = await c.fetchval("SELECT COALESCE(MAX(position) + 1, 0) FROM register_rows"
                               " WHERE section_id=$1 AND period_key=$2", sec["id"], str(y))
        added = 0
        for t in await _year_tasks(c, dept["id"], y):
            if t["status"] in ("completed", "postponed"):
                continue
            wk = _wk(t["week_start"]) if t["week_start"] else str(y)
            data = {"ms": t["title"], "owner": "", "pre": "",
                    "result": t["outcome"] or t["blocker_reason"] or "",
                    "from": f"Незавршена задача {y} ({wk}, {t['status']}) | Unfinished task {y} ({wk}, {t['status']})"}
            if await _put(c, actor, sec, dept["id"], str(y), f"fill:task:{t['id']}", data, pos + added, False):
                added += 1
        issues = await _weekly_rows(c, dept["id"], y)
        for _sid, (s, rows) in issues.items():
            if s["section_key"] != "issues":
                continue
            for r in rows:
                d = r["data"] or {}
                if not is_open(s, d):
                    continue
                data = {"ms": (d.get("issue") or "").strip()[:500], "owner": d.get("owner") or "", "pre": "",
                        "result": d.get("action") or "",
                        "from": f"Отворен проблем {d.get('no') or ''} ({r['period_key']}) | Open issue {d.get('no') or ''} ({r['period_key']})"}
                if await _put(c, actor, sec, dept["id"], str(y), f"fill:issue:{r['row_ref']}", data, pos + added, False):
                    added += 1
    return {"added": added}


@router.post("/{department_id}/{year}/fill/workload")
async def fill_workload(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """The plan's workload table ← this year's figures (the workbook's
    `fill: "workload"`): weeks with entries, task entries, completed, and the
    row count of each weekly register. Only this year's column is written; the
    next year's assumptions stay as typed."""
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        sec = await _plan_section(c, dept["id"], "workload")
        calc = await calculate(c, dept, y)
        m = calc["method"]
        lines = [("weeks", "Недели со внесови | Weeks with entries", m["weeks_with_entries"]),
                 ("tasks", "Задачи | Tasks", m["entries"]),
                 ("completed", "Завршени задачи | Completed tasks", m["completed"])]
        lines += [(f"reg:{d['register']}", f"{d['title_mk'] or d['title']} | {d['title']}", d["items"])
                  for d in calc["devsum"]]
        # The year columns are named by the workbook build ("y26", "y27": this
        # year, next year) — read them from the section, not from this code.
        cols = [f["k"] for f in (sec["definition"] or {}).get("fields", [])
                if isinstance(f, dict) and f.get("k") and f["k"] != "ind"]
        this_year = cols[0] if cols else "y26"
        written = 0
        for i, (key, label, val) in enumerate(lines):
            await _put(c, actor, sec, dept["id"], str(y), f"fill:wl:{key}", {"ind": label, this_year: str(val)}, i, True)
            written += 1
    return {"rows": written}


@router.post("/{department_id}/{year}/accept-plan")
async def accept_plan(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """Confirm and accept the plan for the next year (the workbook's
    planPopulate): each roadmap row becomes a planned task in the week of its
    start, with a "Due" reminder task in the week of its end. Accepting again
    updates those tasks instead of duplicating them (stable external_ref), and
    a task that is already completed is never reopened (capture moves status
    forward only)."""
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        sec = await _plan_section(c, dept["id"], "roadmap")
        rows = await c.fetch("SELECT row_ref, data FROM register_rows WHERE section_id=$1 AND period_key=$2"
                             " ORDER BY position, created_at", sec["id"], str(y))
    tasks, skipped = [], []
    plan = f"plan-{y + 1}"
    for r in rows:
        d = r["data"] or {}
        title = (d.get("ms") or "").strip()
        try:
            start = date.fromisoformat(d["start"]) if d.get("start") else None
            end = date.fromisoformat(d["end"]) if d.get("end") else None
        except ValueError:
            start = end = None
        if not title or start is None:
            skipped.append({"row_ref": r["row_ref"], "reason": "no milestone or no start date"})
            continue
        desc = "\n\n".join(x for x in (d.get("result") or "", f"План {y + 1} | Plan {y + 1}") if x)
        ref = f"pp-plan:{dept['code']}:{y + 1}:rm:{r['row_ref']}"[:200]
        tasks.append(CaptureTask(external_ref=ref, title=title[:500], description=desc, status="pending",
                                 task_type="other", department=dept["code"], tags=[plan],
                                 week_start=start, due_date=end or start))
        if end and end != start:
            tasks.append(CaptureTask(external_ref=f"pp-plan:{dept['code']}:{y + 1}:rmd:{r['row_ref']}"[:200],
                                     title=f"Рок | Due: {title}"[:500], status="pending", task_type="other",
                                     department=dept["code"], tags=[plan, "due"], week_start=end, due_date=end))
    result = {"created": 0, "updated": 0, "skipped": []}
    if tasks:
        result = await import_capture(CapturePayload(
            session_meta={"source": "plan-acceptance", "department": dept["code"], "plan_year": y + 1},
            tasks=tasks), actor)
    return {"plan_year": y + 1, "created": result["created"], "updated": result["updated"],
            "skipped": skipped + result["skipped"]}
