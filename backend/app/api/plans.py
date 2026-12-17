"""Cultivation and drying plan calculators — the last part of Phase 5 of
docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

The Cultivation workbook builds its annual cultivation plan (cpBuild: every
flowering room runs its own cycle of cuttings → rooting → vegetation →
flowering → harvest → cleaning, within the capacity of the cloning and
vegetation rooms) and the Production workbook builds its drying and
processing plan from those harvests (dpBuild: drying room with hanging
capacity and cleaning days → curing → trimming → packaging → warehouse). The
calculations are ported unchanged to app.plans.cultivation_plan /
app.plans.drying_plan; this module reads and writes the register rows.

    POST /registers/{dept}/{year}/fill/rooms     Cultivation: rooms from the premises layout
    POST /registers/{dept}/{year}/fill/drooms    Production: rooms from the premises layout
    POST /registers/{dept}/{year}/fill/cplan     build the annual cultivation plan
    POST /registers/{dept}/{year}/fill/dimport   Production: the harvests from Cultivation's plan
    POST /registers/{dept}/{year}/fill/dplan     build the drying and processing plan
    POST /registers/{dept}/{week}/fill/week-steps   this week's steps of the plan → WWF tasks
    GET  /registers/{dept}/{week}/plan-week      this week's steps of the plan
    plan_calc()                                  gantt, month, check, year — added to /calculated

What WWF does differently from the workbook, on purpose:
  * the plan year is the year the registers are opened on (the rules' year is
    set to it), so the plan lives where it is shown;
  * the previous year's batches are passed to the calculator as they are, so a
    room still taken over New Year is respected; they are never rewritten;
  * Production reads Cultivation's batches from the database (by the stable
    batch key), instead of a file — the "older file" question does not arise,
    and what a load changed is returned to the person and shown by the check.
"""
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException

from app.api.registers import _department, catalogue, check_period, wb_code_of, week_locked
from app.db import rls
from app.deps import require_role
from app.plans import cultivation_plan as cp
from app.plans import drying_plan as dp
from app.roles import ELEVATED_ROLES
from app.worktime import facility_today

router = APIRouter(prefix="/registers", tags=["year documents"])

CTX = "__ctx__"           # the status a context row of another year carries through the drying build


def _year(year: str) -> int:
    if not (year.isdigit() and len(year) == 4):
        raise HTTPException(422, "the period of a year document is a year like 2026")
    return int(year)


async def _secs(c, dept_id, mode: str) -> dict:
    rows = await c.fetch("SELECT * FROM department_sections WHERE department_id=$1 AND mode=$2 AND is_active",
                         dept_id, mode)
    return {r["section_key"]: r for r in rows}


async def _rows(c, sec, periods) -> list[dict]:
    if sec is None:
        return []
    rows = await c.fetch("SELECT id, data, period_key FROM register_rows WHERE section_id=$1"
                         " AND period_key = ANY($2::text[]) ORDER BY position, created_at",
                         sec["id"], [str(p) for p in periods])
    return [{**{k: ("" if v is None else str(v)) for k, v in (r["data"] or {}).items()},
             "id": str(r["id"]), "_period": r["period_key"]} for r in rows]


def _clean(row: dict) -> dict:
    return {k: ("" if v is None else str(v)) for k, v in row.items() if k != "id" and not k.startswith("_")}


async def _write(c, actor, sec, period: str, rows: list[dict]) -> None:
    """The section's rows of the period become exactly `rows`, in that order
    (an existing row is updated in place, so its id and history stay)."""
    have = {str(r["id"]) for r in await c.fetch(
        "SELECT id FROM register_rows WHERE section_id=$1 AND period_key=$2", sec["id"], period)}
    keep = set()
    for pos, r in enumerate(rows):
        data = _clean(r)
        if r.get("id") and str(r["id"]) in have:
            keep.add(str(r["id"]))
            await c.execute("UPDATE register_rows SET data=$2, position=$3, source='app', updated_by=$4,"
                            " updated_at=now() WHERE id=$1 AND (data IS DISTINCT FROM $2 OR position<>$3)",
                            r["id"], data, pos, actor["id"])
        else:
            await c.execute(
                "INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref, position,"
                " data, source, created_by, updated_by) VALUES ($1,$2,$3,$4,gen_random_uuid()::text,$5,$6,'app',$7,$7)",
                actor["org_id"], sec["id"], sec["department_id"], period, pos, data, actor["id"])
    gone = [i for i in have if i not in keep]
    if gone:
        await c.execute("DELETE FROM register_rows WHERE id = ANY($1::uuid[])", gone)


def _need(secs: dict, *keys) -> None:
    missing = [k for k in keys if k not in secs]
    if missing:
        raise HTTPException(409, f"this department has no plan section {missing} — sync the sections first")


def _rules(rows: list[dict], y: int) -> dict:
    r = dict(rows[0]) if rows else {}
    r["year"] = str(y)                 # the plan year is the year the registers are opened on
    return r


# ── Cultivation ──────────────────────────────────────────────────────────────

async def _cult(c, dept_id, y: int) -> dict:
    secs = await _secs(c, dept_id, "cplan")
    return {"secs": secs,
            "rules": await _rows(c, secs.get("c_rules"), [y]),
            "rooms": await _rows(c, secs.get("c_rooms"), [y]),
            "strains": await _rows(c, secs.get("c_strains"), [y]),
            "batches": await _rows(c, secs.get("c_batches"), [y - 1, y])}


async def _fill_rooms(c, actor, dept, y: int, mode: str, sec_key: str, rules_key: str, layout: list[dict]) -> int:
    secs = await _secs(c, dept["id"], mode)
    _need(secs, sec_key, rules_key)
    have = await _rows(c, secs[sec_key], [y])
    names = {r.get("name") for r in have}
    out, n = list(have), 0
    for w in layout:
        if w["name"] in names:
            continue
        out.append({"id": None, "name": w["name"], "kind": w["kind"], "area": w.get("area", ""),
                    "note": "Од распоредот на објектот | From the premises layout"
                            + (f": {w['note']}" if w.get("note") else "")})
        n += 1
    if n:
        await _write(c, actor, secs[sec_key], str(y), out)
    if not await _rows(c, secs[rules_key], [y]):
        await _write(c, actor, secs[rules_key], str(y), [{"id": None, "year": str(y)}])
    return n


def _dept_cfg(dept) -> dict:
    return catalogue()["departments"].get(wb_code_of(dept["code"]) or "", {}) or {}


@router.post("/{department_id}/{year}/fill/rooms")
async def fill_rooms(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        layout = _dept_cfg(dept).get("cplan_rooms") or []
        if not layout:
            raise HTTPException(409, "this department has no cultivation plan")
        return {"rows": await _fill_rooms(c, actor, dept, y, "cplan", "c_rooms", "c_rules", layout)}


@router.post("/{department_id}/{year}/fill/cplan")
async def fill_cplan(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        d = await _cult(c, dept["id"], y)
        _need(d["secs"], "c_rules", "c_rooms", "c_strains", "c_batches")
        r = cp.build(_rules(d["rules"], y), d["rooms"], d["strains"], d["batches"], y)
        if r.get("miss"):
            return {"miss": r["miss"]}
        mine = [b for b in r["rows"] if b.get("_period", str(y)) == str(y)]
        await _write(c, actor, d["secs"]["c_batches"], str(y), mine)
    return {"added": r["added"], "kept": r["kept"], "fixed": r["fixed"], "stagger": r["stagger"], "year": y}


# ── Production ───────────────────────────────────────────────────────────────

async def _prod(c, dept_id, y: int) -> dict:
    secs = await _secs(c, dept_id, "dplan")
    batches = await _rows(c, secs.get("d_batches"), [y - 1, y])
    for b in batches:                      # last year's batches hold their rooms, and are never rebuilt
        if b["_period"] != str(y):
            b["_status"], b["status"] = b.get("status", ""), CTX
    return {"secs": secs,
            "rules": await _rows(c, secs.get("d_rules"), [y]),
            "rooms": await _rows(c, secs.get("d_rooms"), [y]),
            "harvests": await _rows(c, secs.get("d_harvest"), [y]),
            "batches": batches}


def _mine(rows: list[dict], y: int) -> list[dict]:
    return [b for b in rows if b.get("_period", str(y)) == str(y) and b.get("status") != CTX]


@router.post("/{department_id}/{year}/fill/drooms")
async def fill_drooms(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """The workbook's rule: curing before drying (its name holds the word for
    drying), secondary packaging is outside the plan, de-bucking is not a room
    of this plan."""
    import re
    kinds = [(re.compile(r"завршно сушење|curing", re.I), "Завршно сушење | Curing"),
             (re.compile(r"сушење|drying", re.I), "Сушење | Drying"),
             (re.compile(r"кастрење|trimming", re.I), "Кастрење | Trimming"),
             (re.compile(r"секундарно|secondary", re.I), "Друго / не е во планот | Other / not in the plan"),
             (re.compile(r"пакување|packaging", re.I), "Пакување | Packaging")]
    out = re.compile(r"примарно кастрење|de-bucking", re.I)
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        layout = []
        for r in _dept_cfg(dept).get("rooms") or []:
            k = None if out.search(r["name"]) else next((k for rx, k in kinds if rx.search(r["name"])), None)
            if k:
                layout.append({"name": r["name"], "kind": k, "area": r.get("area", "")})
        if not layout:
            raise HTTPException(409, "this department has no drying plan")
        return {"rows": await _fill_rooms(c, actor, dept, y, "dplan", "d_rooms", "d_rules", layout)}


def _cult_src(on: date) -> str:
    return f"Одгледување {on.isoformat()} | Cultivation {on.isoformat()}"


@router.post("/{department_id}/{year}/fill/dimport")
async def fill_dimport(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """Production ← Cultivation, by the cultivation batch key: the harvests of
    the plan year from Cultivation's plan (this year's and last year's rows).
    Planned drying batches follow; started ones are not touched and what
    differs is returned (and listed by the check)."""
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        d = await _prod(c, dept["id"], y)
        _need(d["secs"], "d_harvest", "d_batches")
        cult = await c.fetchrow("SELECT id FROM departments WHERE code='cultivation'")
        if cult is None:
            raise HTTPException(409, "this organisation has no Cultivation department")
        cs = await _secs(c, cult["id"], "cplan")
        rows = [r for r in await _rows(c, cs.get("c_batches"), [y - 1, y])
                if str(r.get("aharv") or r.get("harvest") or "")[:4] == str(y)]
        res = dp.load_from_cultivation(d["harvests"], d["batches"], rows, _cult_src(facility_today()))
        await _write(c, actor, d["secs"]["d_harvest"], str(y), res["harvests"])
        batches = res["batches"]
        redone, cant = 0, False
        if res["redo"]:
            b = dp.build(_rules(d["rules"], y), d["rooms"], res["harvests"], batches, y, only=set(res["redo"]))
            if b.get("miss"):
                cant = True
            else:
                batches, redone = b["rows"], b["added"]
        await _write(c, actor, d["secs"]["d_batches"], str(y), _mine(batches, y))
    return {"loaded": len(rows), "redone": redone, "dropped": res["dropped"], "cant": cant,
            "open": res["open"], "changes": res["changes"],
            "twins": [{"hand": t["m"].get("batch", ""), "cultivation": t["h"].get("batch", ""),
                       "harvest": t["h"].get("harvest", "")} for t in res["twins"]]}


@router.post("/{department_id}/{year}/fill/dplan")
async def fill_dplan(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        d = await _prod(c, dept["id"], y)
        _need(d["secs"], "d_rules", "d_rooms", "d_harvest", "d_batches")
        r = dp.build(_rules(d["rules"], y), d["rooms"], d["harvests"], d["batches"], y)
        if r.get("miss"):
            return {"miss": r["miss"]}
        mine = _mine(r["rows"], y)
        await _write(c, actor, d["secs"]["d_batches"], str(y), mine)
    return {"added": r["added"], "kept": len(mine) - r["added"]}


# ── what is calculated, not stored ───────────────────────────────────────────

async def plan_calc(c, dept, y: int) -> dict | None:
    code = dept["code"]
    today = facility_today().isoformat()
    if code == "cultivation":
        d = await _cult(c, dept["id"], y)
        if "c_batches" not in d["secs"]:
            return None
        p = cp.prepare(_rules(d["rules"], y), d["rooms"], d["strains"], d["batches"], y)
        return {"kind": "cultivation", "gantt": cp.gantt(p), "month": cp.month(p),
                "check": cp.check(p, d["batches"], today), "year": cp.year_summary(p)}
    if code == "production":
        d = await _prod(c, dept["id"], y)
        if "d_batches" not in d["secs"]:
            return None
        for b in d["batches"]:              # the check and the gantt see last year's batches as they are
            if b.get("status") == CTX:
                b["status"] = b.pop("_status", "")
        p = dp.prepare(_rules(d["rules"], y), d["rooms"], d["harvests"], d["batches"], y)
        return {"kind": "production", "gantt": dp.gantt(p), "month": dp.month(p),
                "check": dp.check(p, [], today)}
    return None


async def week_events(c, dept, monday: date) -> list[dict] | None:
    """The plan's steps in the week starting on `monday`, from the plan of the
    week's year and of the next one (a plan's first cuttings and vegetation
    fall in the year before it), each step once. None for a department
    without an annual plan."""
    y = (monday + timedelta(days=3)).year
    out: dict = {}
    for py in (y, y + 1):
        if dept["code"] == "cultivation":
            d = await _cult(c, dept["id"], py)
            p = cp.prepare(_rules(d["rules"], py), d["rooms"], d["strains"], d["batches"], py)
            evs = cp.week_events(p["batches"], p["rooms"], monday.isoformat())
        elif dept["code"] == "production":
            d = await _prod(c, dept["id"], py)
            for b in d["batches"]:
                if b.get("status") == CTX:
                    b["status"] = b.pop("_status", "")
            p = dp.prepare(_rules(d["rules"], py), d["rooms"], d["harvests"], d["batches"], py)
            evs = dp.week_events(p["batches"], monday.isoformat())
        else:
            return None
        for e in evs:
            out.setdefault(e["pk"], e)
    return sorted(out.values(), key=lambda e: e["d"])


def _plan_year(e: dict, y: int) -> int:
    """The plan a step belongs to: the year in its batch key (cp:2027-C180-01:cut), else the week's year."""
    k = e["pk"].split(":")[1] if e["pk"].count(":") >= 2 else ""
    return int(k[:4]) if k[:4].isdigit() and k[4:5] == "-" else y


def _monday(period: str) -> date:
    period = check_period("weekly", period)
    return date.fromisocalendar(int(period[:4]), int(period[6:]), 1)


@router.get("/{department_id}/{period}/plan-week")
async def plan_week(department_id: str, period: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """The steps of the annual plan that fall in one ISO week (the weekly
    workbook's "This week in the plan")."""
    monday = _monday(period)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        return await week_events(c, dept, monday) or []


@router.post("/{department_id}/{period}/fill/week-steps")
async def fill_week_steps(
    department_id: str,
    period: str,
    actor: dict = Depends(require_role(*ELEVATED_ROLES)),
):
    """The steps of the annual plan in one ISO week become WWF tasks (the
    workbook's "Add this week's steps as tasks", cweek / dweek). A step is
    found again by its stable id (external_ref pp-plan:<dept>:<step id>): a
    task still pending follows the plan when the date moves, a started task
    keeps its own dates and is counted as left. First draft by
    qwen/qwen4-35b-a3b, reviewed and corrected."""
    from app.api.capture import CapturePayload, CaptureTask, import_capture

    period = check_period("weekly", period)
    monday = _monday(period)
    y = (monday + timedelta(days=3)).year

    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        if await week_locked(c, dept["id"], check_period("weekly", period)):
            # the workbook refuses too: a locked week is the submitted record
            raise HTTPException(409, "This week's report is locked — it is the submitted record")
        events = await week_events(c, dept, monday)
        if events is None:
            raise HTTPException(409, "this department has no annual plan")
        tag = "cplan" if dept["code"] == "cultivation" else "dplan"

        refs = [
            f"pp-plan:{dept['code']}:{e['pk']}"[:200]
            for e in events
        ]

        existing = await c.fetch(
            "SELECT external_ref, status, title, week_start, due_date "
            "FROM tasks WHERE is_deleted = false AND external_ref = ANY($1::text[])",
            refs,
        )
        existing_map = {r["external_ref"]: dict(r) for r in existing}

    created = updated = unchanged = left = 0
    tasks_to_send = []

    for i, e in enumerate(events):
        ref = refs[i]
        title = (
            f"{cp.mk(e['s'])}: {e['b']} — {cp.mk(e['r'])}"
            if e["r"]
            else f"{cp.mk(e['s'])}: {e['b']}"
        )
        description = (
            f"{cp.en(e['s'])}: {e['b']}"
            + (f", {cp.en(e['r']) or e['r']}" if e["r"] else "")
            + (f", {e['p']}" if e["p"] else "")
        )
        start = date.fromisoformat(e["d"])
        end = date.fromisoformat(e.get("e") or e["d"])

        ex = existing_map.get(ref)
        if ex is not None:
            if (
                ex["title"] == title
                and ex["week_start"] == start
                and ex["due_date"] == end
            ):
                unchanged += 1
                continue
            if ex["status"] != "pending":
                left += 1
                continue

        tasks_to_send.append(
            CaptureTask(
                external_ref=ref,
                title=title,
                description=description,
                status="pending",
                task_type="other",
                department=dept["code"],
                tags=[f"plan-{_plan_year(e, y)}", tag],
                week_start=start,
                due_date=end,
                reference_code=e["code"] or None,
            )
        )

    if tasks_to_send:
        result = await import_capture(
            CapturePayload(
                session_meta={"period": period, "department": dept["code"]},
                tasks=tasks_to_send,
            ),
            actor,
        )
        created = result["created"]
        updated = result["updated"]
    else:
        result = {"skipped": []}

    return {
        "week": period,
        "steps": len(events),
        "created": created,
        "updated": updated,
        "unchanged": unchanged,
        "left": left,
        "skipped": result["skipped"],
    }
