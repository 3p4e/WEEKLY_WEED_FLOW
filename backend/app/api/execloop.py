"""The executive loop — Phase 6 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

In the department workbooks the executive page keeps a register of what the
departments ask management to decide (their weekly issues, and the lines of
"Decisions needed from management", "Recommendations" and "Recommendations
and decisions for approval" in their year documents) and a list of the CEO's
tasks and directives. It sends both back to each department as a
`pp-exec-directives/1` file, which the department loads into its plan,
section "Management directions", where it writes its answer — and the answer
returns to the executive with the next annual file.

In WWF the loop runs on the shared database:

    GET  /executive/requests?year=      the decision requests of the year, with their decisions
    PUT  /executive/decisions           {request_key, year, decision, note}   — executives only
    GET  /executive/directives          the CEO's tasks and directives
    POST /executive/directives          {title, description?, department_id?, owner_role?, due_date?, priority?}
    PATCH /executive/directives/{id}    {… , status}
    GET  /executive/directions?year=    every department's "Management directions" with its answers
    GET  /executive/directives-file/{department_id}?year=   the pp-exec-directives/1 file, for a department still on its workbook
    POST /executive/directives-file     a pp-exec-directives/1 file made by the workbook-era executive page
    POST /registers/{department_id}/{year}/load-directions  bring the department's directions up to date

Every directive and decision lands in the department's plan for that year
(register rows of plan.directions, row_ref `dir:<id>` / `dec:<request key>`),
keeping the department's answer and state when a directive is edited again.
"""
import re
from datetime import date

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.registers import _department, _sections, is_open, wb_code_of
from app.db import rls, rls_users
from app.deps import dept_scope, require_role, uuid_or_422
from app.notify import safe_emit
from app.roles import DEPT_SCOPED_ROLES, ELEVATED_ROLES, EXECUTIVE_ROLES
from app.worktime import facility_today

router = APIRouter(tags=["executive loop"])

DECISIONS = {
    "approved": "Одобрено | Approved",
    "deferred": "Одложено | Deferred",
    "rejected": "Одбиено | Rejected",
    "more_info": "Потребни се повеќе податоци | More information needed",
}
PRIORITY = {"high": "Висок | High", "medium": "Среден | Medium", "low": "Низок | Low"}
STATUS = {"open": "Отворено | Open", "in_progress": "Во тек | In progress", "completed": "Завршено | Completed"}
RECEIVED = "Примена | Received"
# year-document sections whose every line is a request to management
TEXT_REQUESTS = (("annual", "decisions"), ("plan", "p_rec"), ("ops", "recommend"))
_YEAR = re.compile(r"^\d{4}$")


def _year(y) -> int:
    if not _YEAR.match(str(y or "")):
        raise HTTPException(422, "year must be like 2026")
    return int(y)


def _mk(label: str) -> str:
    return label.split(" | ", 1)[0]


def _en(label: str) -> str:
    return label.split(" | ", 1)[-1]


# ── requests ─────────────────────────────────────────────────────────────────

async def requests_for(c, y: int, only_dept: str | None = None) -> list[dict]:
    """Every request of the year, from the department data as it stands now."""
    depts = {str(r["id"]): r for r in await c.fetch("SELECT id, code, name, name_mk FROM departments")}
    out = []
    # weekly issues — the latest version of each issue in the year
    rows = await c.fetch(
        "SELECT r.department_id, r.row_ref, r.period_key, r.data, s.definition, s.section_key"
        " FROM register_rows r JOIN department_sections s ON s.id = r.section_id"
        " WHERE s.mode='weekly' AND s.section_key='issues' AND r.period_key LIKE $1"
        " ORDER BY r.period_key", f"{y}-W%")
    latest: dict = {}
    for r in rows:
        k = (str(r["department_id"]), r["row_ref"])
        first = latest.get(k, {}).get("first_seen") or r["period_key"]
        latest[k] = {"row": r, "first_seen": first}
    for (dep, ref), v in latest.items():
        d, r = depts.get(dep), v["row"]
        if d is None or (only_dept and dep != only_dept):
            continue
        data = r["data"] or {}
        text = " ".join(x for x in ((data.get("no") or "").strip(), (data.get("issue") or "").strip()) if x)
        if (data.get("action") or "").strip():
            text += f" — {data['action'].strip()}"
        if not text.strip():
            continue
        out.append({"request_key": f"i:{d['code']}:iss:{ref}"[:300], "department_id": dep,
                    "department": d["code"], "department_name": d["name"], "department_name_mk": d["name_mk"],
                    "source": "issue", "text": text.strip(), "first_seen": v["first_seen"],
                    "last_seen": r["period_key"], "open": is_open({"definition": r["definition"]}, data)})
    # lines of the year documents
    rows = await c.fetch(
        "SELECT r.department_id, r.row_ref, r.data, s.mode, s.section_key"
        " FROM register_rows r JOIN department_sections s ON s.id = r.section_id"
        " WHERE r.period_key=$1 AND (s.mode, s.section_key) IN (('annual','decisions'),('plan','p_rec'),('ops','recommend'))"
        " ORDER BY r.position, r.created_at", str(y))
    for r in rows:
        dep = str(r["department_id"])
        d = depts.get(dep)
        if d is None or (only_dept and dep != only_dept):
            continue
        for i, line in enumerate(x.strip(" -•\t") for x in str((r["data"] or {}).get("text") or "").splitlines()):
            if not line:
                continue
            out.append({"request_key": f"i:{d['code']}:{r['mode']}.{r['section_key']}:{r['row_ref']}:{i}"[:300],
                        "department_id": dep, "department": d["code"], "department_name": d["name"],
                        "department_name_mk": d["name_mk"], "source": f"{r['mode']}.{r['section_key']}",
                        "text": line, "first_seen": str(y), "last_seen": str(y), "open": True})
    return out


def _scope(actor: dict) -> str | None:
    return dept_scope(actor)


@router.get("/executive/requests")
async def list_requests(year: str = Query(...), actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """The decision register of the year: every request, undecided first. A
    department-scoped manager sees their own department's requests and the
    decisions on them."""
    y = _year(year)
    async with rls(actor) as c:
        reqs = await requests_for(c, y, _scope(actor))
        decs = {r["request_key"]: r for r in await c.fetch("SELECT * FROM exec_decisions")}
    keys = {r["request_key"] for r in reqs}
    for r in reqs:
        d = decs.get(r["request_key"])
        r["decision"] = _dec_out(d) if d else None
    # decisions whose request has since disappeared (edited or deleted) stay visible
    scope = _scope(actor)
    orphans = [dict(request_key=k, department_id=str(d["department_id"]) if d["department_id"] else None,
                    source=d["source"], text=d["request_text"], orphan=True, decision=_dec_out(d))
               for k, d in decs.items() if k not in keys and d["request_year"] == y
               and (not scope or str(d["department_id"]) == scope)]
    reqs.sort(key=lambda r: (r["decision"] is not None, r["department"], r["first_seen"]))
    return {"year": y, "requests": reqs, "orphans": orphans,
            "counts": {"requests": len(reqs), "undecided": sum(1 for r in reqs if r["decision"] is None)}}


def _dec_out(d) -> dict:
    return {"decision": d["decision"], "label": DECISIONS[d["decision"]], "note": d["note"] or "",
            "decided_by": str(d["decided_by"]), "decided_at": d["decided_at"].isoformat(),
            "request_text": d["request_text"]}


class DecisionIn(BaseModel):
    request_key: str = Field(min_length=3, max_length=300)
    year: int = Field(ge=2000, le=2100)
    decision: str
    note: str | None = Field(default=None, max_length=4000)


@router.put("/executive/decisions")
async def decide(body: DecisionIn, actor: dict = Depends(require_role(*EXECUTIVE_ROLES))):
    if body.decision not in DECISIONS:
        raise HTTPException(422, f"decision must be one of {list(DECISIONS)}")
    async with rls(actor) as c:
        req = next((r for r in await requests_for(c, body.year) if r["request_key"] == body.request_key), None)
        if req is None:
            raise HTTPException(404, "No such request in that year")
        row = await c.fetchrow(
            "INSERT INTO exec_decisions(org_id, request_key, request_year, department_id, source, request_text,"
            " decision, note, decided_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"
            " ON CONFLICT (org_id, request_key) DO UPDATE SET decision=EXCLUDED.decision, note=EXCLUDED.note,"
            "   request_text=EXCLUDED.request_text, decided_by=EXCLUDED.decided_by, decided_at=now()"
            " RETURNING *",
            actor["org_id"], body.request_key, body.year, req["department_id"], req["source"], req["text"],
            body.decision, (body.note or "").strip() or None, actor["id"])
        pushed = await push_directions(c, actor, req["department_id"], body.year)
        await _notify(c, actor, [req["department_id"]], "exec_decision",
                      {"decision": body.decision, "department": req["department"], "text": req["text"][:120]},
                      str(row["id"]))
    return {"decision": _dec_out(row), "directions": pushed}


# ── directives ───────────────────────────────────────────────────────────────

class DirectiveIn(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    description: str | None = Field(default=None, max_length=4000)
    department_id: str | None = Field(default=None, max_length=64)
    owner_role: str | None = Field(default=None, max_length=120)
    due_date: date | None = None
    priority: str = "medium"


class DirectivePatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    description: str | None = Field(default=None, max_length=4000)
    owner_role: str | None = Field(default=None, max_length=120)
    due_date: date | None = None
    priority: str | None = None
    status: str | None = None


def _dir_out(r) -> dict:
    return {"id": str(r["id"]), "title": r["title"], "description": r["description"] or "",
            "department_id": str(r["department_id"]) if r["department_id"] else None,
            "owner_role": r["owner_role"] or "", "due_date": r["due_date"].isoformat() if r["due_date"] else None,
            "priority": r["priority"], "status": r["status"],
            "created_at": r["created_at"].isoformat(), "updated_at": r["updated_at"].isoformat()}


@router.get("/executive/directives")
async def list_directives(actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    scope = _scope(actor)
    async with rls(actor) as c:
        rows = await c.fetch(
            "SELECT * FROM exec_directives WHERE ($1::uuid IS NULL OR department_id IS NULL OR department_id=$1::uuid)"
            " ORDER BY (status='completed'), due_date NULLS LAST, created_at", scope)
    return [_dir_out(r) for r in rows]


async def _targets(c, dept_id) -> list[str]:
    if dept_id:
        return [str(dept_id)]
    return [str(r["id"]) for r in await c.fetch("SELECT id FROM departments WHERE is_active AND parent_id IS NULL")]


@router.post("/executive/directives", status_code=201)
async def create_directive(body: DirectiveIn, actor: dict = Depends(require_role(*EXECUTIVE_ROLES))):
    if body.priority not in PRIORITY:
        raise HTTPException(422, f"priority must be one of {list(PRIORITY)}")
    async with rls(actor) as c:
        if body.department_id:
            uuid_or_422(body.department_id, "department_id must be a uuid")
            if not await c.fetchval("SELECT 1 FROM departments WHERE id=$1", body.department_id):
                raise HTTPException(422, "Unknown department")
        row = await c.fetchrow(
            "INSERT INTO exec_directives(org_id, department_id, title, description, owner_role, due_date, priority,"
            " created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
            actor["org_id"], body.department_id, body.title.strip(), (body.description or "").strip() or None,
            (body.owner_role or "").strip() or None, body.due_date, body.priority, actor["id"])
        targets = await _targets(c, row["department_id"])
        y = facility_today().year
        for t in targets:
            await push_directions(c, actor, t, y)
        await _notify(c, actor, targets, "exec_directive", {"title": row["title"][:120]}, str(row["id"]))
    return _dir_out(row)


@router.patch("/executive/directives/{directive_id}")
async def update_directive(directive_id: str, body: DirectivePatch,
                           actor: dict = Depends(require_role(*EXECUTIVE_ROLES))):
    uuid_or_422(directive_id, "directive id must be a uuid")
    if body.priority is not None and body.priority not in PRIORITY:
        raise HTTPException(422, f"priority must be one of {list(PRIORITY)}")
    if body.status is not None and body.status not in STATUS:
        raise HTTPException(422, f"status must be one of {list(STATUS)}")
    fields = body.model_dump(exclude_unset=True)
    async with rls(actor) as c:
        cur = await c.fetchrow("SELECT * FROM exec_directives WHERE id=$1", directive_id)
        if cur is None:
            raise HTTPException(404, "Not found")
        sets, args = [], [directive_id]
        for k, v in fields.items():
            args.append(v.strip() if isinstance(v, str) else v)
            sets.append(f"{k}=${len(args)}")
        if sets:
            cur = await c.fetchrow(f"UPDATE exec_directives SET {', '.join(sets)}, updated_at=now()"
                                   " WHERE id=$1 RETURNING *", *args)
        for t in await _targets(c, cur["department_id"]):
            await push_directions(c, actor, t, cur["created_at"].year)
    return _dir_out(cur)


# ── into the department's plan ───────────────────────────────────────────────

async def push_directions(c, actor: dict, dept_id: str, y: int) -> int:
    """Bring the department's "Management directions" (plan.directions, period
    = year) up to date with every directive to it (or to all) and every
    decision on its requests. The department's answer and state are kept."""
    sec = next((s for s in await _sections(c, dept_id, "plan") if s["section_key"] == "directions"), None)
    if sec is None:
        return 0
    rows = []
    for d in await c.fetch(
            "SELECT * FROM exec_directives WHERE (department_id=$1 OR department_id IS NULL)"
            " AND extract(year FROM created_at AT TIME ZONE 'Europe/Skopje') = $2", dept_id, y):
        text = d["title"] + (f" — {d['description']}" if d["description"] else "")
        text += f" (приоритет: {_mk(PRIORITY[d['priority']])}; {_mk(STATUS[d['status']])} | " \
                f"priority: {_en(PRIORITY[d['priority']])}; {_en(STATUS[d['status']])})"
        rows.append((f"dir:{d['id']}", {"date": d["created_at"].date().isoformat(), "dir": text,
                                         "due": d["due_date"].isoformat() if d["due_date"] else ""}))
    for d in await c.fetch("SELECT * FROM exec_decisions WHERE department_id=$1 AND request_year=$2",
                           dept_id, y):
        lab = DECISIONS[d["decision"]]
        note = f" — {d['note']}" if d["note"] else ""
        text = (f"Одлука за барањето „{d['request_text']}“: {_mk(lab)}{note} | "
                f"Decision on the request “{d['request_text']}”: {_en(lab)}{note}")
        rows.append((f"dec:{d['request_key']}"[:200], {"date": d["decided_at"].date().isoformat(), "dir": text, "due": ""}))
    n = 0
    for pos, (ref, data) in enumerate(rows):
        await c.execute(
            "INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref, position, data,"
            " source, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'app',$8,$8)"
            " ON CONFLICT (org_id, section_id, period_key, row_ref) DO UPDATE SET"
            "   data = EXCLUDED.data || jsonb_build_object("
            "     'answer', COALESCE(register_rows.data->'answer', '\"\"'::jsonb),"
            "     'state',  COALESCE(register_rows.data->'state', to_jsonb($9::text))),"
            "   updated_by=EXCLUDED.updated_by, updated_at=now()",
            actor["org_id"], sec["id"], dept_id, str(y), ref, 1000 + pos,
            {**data, "answer": "", "state": RECEIVED}, actor["id"], RECEIVED)
        n += 1
    return n


@router.post("/registers/{department_id}/{year}/load-directions")
async def load_directions(department_id: str, year: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        return {"rows": await push_directions(c, actor, str(dept["id"]), y)}


@router.get("/executive/directions")
async def all_directions(year: str = Query(...), actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """Every department's management directions with its answers (the
    executive's "Management directions with department answers")."""
    y = _year(year)
    scope = _scope(actor)
    async with rls(actor) as c:
        rows = await c.fetch(
            "SELECT r.id, r.department_id, r.row_ref, r.data, r.updated_at, d.code, d.name, d.name_mk"
            " FROM register_rows r JOIN department_sections s ON s.id = r.section_id"
            " JOIN departments d ON d.id = r.department_id"
            " WHERE s.mode='plan' AND s.section_key='directions' AND r.period_key=$1"
            " AND ($2::uuid IS NULL OR r.department_id=$2::uuid) ORDER BY d.name, r.position", str(y), scope)
    return [{"id": str(r["id"]), "department_id": str(r["department_id"]), "department": r["code"],
             "department_name": r["name"], "department_name_mk": r["name_mk"], "ref": r["row_ref"],
             "date": (r["data"] or {}).get("date"), "direction": (r["data"] or {}).get("dir"),
             "due": (r["data"] or {}).get("due"), "answer": (r["data"] or {}).get("answer") or "",
             "state": (r["data"] or {}).get("state") or "", "updated_at": r["updated_at"].isoformat()}
            for r in rows]


# ── the workbook-era file, both ways ─────────────────────────────────────────

@router.get("/executive/directives-file/{department_id}")
async def directives_file(department_id: str, year: str = Query(...),
                          actor: dict = Depends(require_role(*EXECUTIVE_ROLES))):
    """`pp-exec-directives/1` for a department that still keeps its workbook:
    the file the workbook loads with "⬇ Load directions"."""
    y = _year(year)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        dirs = await c.fetch("SELECT * FROM exec_directives WHERE (department_id=$1 OR department_id IS NULL)",
                             dept["id"])
        decs = await c.fetch("SELECT * FROM exec_decisions WHERE department_id=$1", dept["id"])
    today = facility_today()
    yy, ww, _ = today.isocalendar()
    return {
        "format": "pp-exec-directives/1", "source": "wwf/1", "generated": today.isoformat() + "T00:00:00Z",
        "department": {"code": wb_code_of(dept["code"]) or dept["code"]}, "week": f"{yy}-W{ww:02d}", "year": y,
        "directives": [{"id": str(d["id"]), "text": d["title"] + (f" — {d['description']}" if d["description"] else ""),
                        "due": d["due_date"].isoformat() if d["due_date"] else None,
                        "priority": PRIORITY[d["priority"]], "status": STATUS[d["status"]]} for d in dirs],
        "decisions": [{"id": d["request_key"], "request": d["request_text"],
                       "decision": "deferred" if d["decision"] == "more_info" else d["decision"],
                       "decision_label": DECISIONS[d["decision"]], "note": d["note"] or "",
                       "date": d["decided_at"].date().isoformat()} for d in decs],
    }


@router.post("/executive/directives-file")
async def import_directives_file(payload: dict = Body(...), actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """A `pp-exec-directives/1` file made by the workbook-era executive page:
    its directions land in the department's plan as the workbook's
    loadDirectives would put them (row per directive / decision, answer and
    state kept on a reload)."""
    if payload.get("format") != "pp-exec-directives/1":
        raise HTTPException(422, "not a pp-exec-directives/1 file")
    from app.workbook_departments import DEPT_ALIASES
    code = DEPT_ALIASES.get(str((payload.get("department") or {}).get("code") or "").lower())
    week = str(payload.get("week") or "")
    y = int(week[:4]) if re.match(r"^\d{4}-W\d{2}$", week) else facility_today().year
    async with rls(actor) as c:
        dept = await c.fetchrow("SELECT id FROM departments WHERE code=$1", code) if code else None
        if dept is None:
            raise HTTPException(422, "the file's department is not a department of this organisation")
        scope = _scope(actor)
        if scope and scope != str(dept["id"]):
            raise HTTPException(403, "this file belongs to another department")
        sec = next((s for s in await _sections(c, dept["id"], "plan") if s["section_key"] == "directions"), None)
        if sec is None:
            raise HTTPException(409, "the department's plan sections are not set up — sync the sections first")
        gen = str(payload.get("generated") or "")[:10] or facility_today().isoformat()
        n = 0
        items = [(f"dir:{x.get('id')}", {"date": gen, "dir": f"{x.get('text', '')} (приоритет: {_mk(x.get('priority') or '')} | priority: {_en(x.get('priority') or '')})",
                                        "due": x.get("due") or ""}) for x in payload.get("directives") or [] if isinstance(x, dict) and x.get("id")]
        items += [(f"dec:{x.get('id')}", {"date": x.get("date") or gen,
                                          "dir": f"Одлука за барањето „{x.get('request', '')}“: {_mk(x.get('decision_label') or '')}"
                                                 f"{' — ' + x['note'] if x.get('note') else ''} | Decision on the request “{x.get('request', '')}”: "
                                                 f"{_en(x.get('decision_label') or '')}{' — ' + x['note'] if x.get('note') else ''}", "due": ""})
                  for x in payload.get("decisions") or [] if isinstance(x, dict) and x.get("id")]
        for pos, (ref, data) in enumerate(items):
            await c.execute(
                "INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref, position, data,"
                " source, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'app',$8,$8)"
                " ON CONFLICT (org_id, section_id, period_key, row_ref) DO UPDATE SET"
                "   data = EXCLUDED.data || jsonb_build_object("
                "     'answer', COALESCE(register_rows.data->'answer', '\"\"'::jsonb),"
                "     'state',  COALESCE(register_rows.data->'state', to_jsonb($9::text))),"
                "   updated_at=now()",
                actor["org_id"], sec["id"], dept["id"], str(y), str(ref)[:200], 2000 + pos,
                {**data, "answer": "", "state": RECEIVED}, actor["id"], RECEIVED)
            n += 1
    return {"department": code, "year": y, "rows": n}


async def _notify(c, actor, dept_ids, verb, params, object_id) -> None:
    """Tell the managers of the departments concerned."""
    try:
        async with rls_users(actor) as uc:
            profs = await uc.fetch("SELECT id, role, department_id FROM profiles"
                                   " WHERE org_id=$1 AND is_deleted=false AND is_active=true", actor["org_id"])
        want = {str(d) for d in dept_ids}
        rcpts = [(str(p["id"]), "report") for p in profs
                 if p["role"] in DEPT_SCOPED_ROLES and str(p["department_id"] or "") in want]
        await safe_emit(c, actor, verb=verb, object_type="executive", object_id=object_id,
                        recipients=rcpts, params=params)
    except Exception:
        pass

