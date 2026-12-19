"""Department registers — Phase 3 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

The department workbooks give every department its own sections: weekly
registers (QC's samples and tests, QP's batch certification, Fertigation's
NetaJet logs, Warehouse receipts…), and the year sections (annual,
operational, plan-roadmap-budget, Cultivation's and Production's plans). This
module is the server side of that model:

* ``department_sections`` — the org's editable copy of each department's
  section definitions, seeded from ``app/data/workbook_sections.json`` (the
  catalogue generated from the built workbooks by
  ``scripts/import_workbook_catalogue.py``);
* ``register_rows`` — the rows of a section for one period (ISO week
  ``2026-W51`` or year ``2026``).

Rows entered here are validated against the section's field definitions
(known keys, select options, dates, numbers and their limits). Rows coming
from a workbook file are stored as the workbook had them: the workbook
already validated them when they were typed, and refusing them here would
lose data. The workbook's row rules (``rules`` in a definition) are
JavaScript expressions; they are kept in the definition for the UI and not
evaluated on the server.

A week whose department report is locked (the submitted record) cannot have
its weekly registers changed.
"""
import json
import re
import uuid
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.db import rls
from app.deps import dept_scope, require_role, uuid_or_422
from app.roles import ADMIN, ELEVATED_ROLES
from app.workbook_departments import WORKBOOK_DEPARTMENTS

router = APIRouter(prefix="/registers", tags=["registers"])

CATALOGUE = Path(__file__).resolve().parent.parent / "data" / "workbook_sections.json"
MODES = ("weekly", "annual", "ops", "plan", "cplan", "dplan")
_WEEK_RE = re.compile(r"^(\d{4})-W(\d{2})$")
_YEAR_RE = re.compile(r"^\d{4}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MAX_VALUE = 5000
MAX_FIELDS = 80


@lru_cache(maxsize=1)
def catalogue() -> dict:
    return json.loads(CATALOGUE.read_text(encoding="utf-8"))


def split_bi(label) -> tuple[str, str | None]:
    """'Македонски | English' -> ('English', 'Македонски')."""
    if not isinstance(label, str):
        return "", None
    if " | " in label:
        mk, en = label.split(" | ", 1)
        return en.strip(), mk.strip()
    return label.strip(), None


def _kind(sec: dict) -> str:
    if sec.get("auto"):
        return "auto"
    if sec.get("kind") == "text":
        return "text"
    return "table"


# ── periods ──────────────────────────────────────────────────────────────────

def week_key(d: date) -> str:
    y, w, _ = d.isocalendar()
    return f"{y}-W{w:02d}"


def check_period(mode: str, period: str) -> str:
    """A weekly period is an ISO week key, a year-mode period a year."""
    if mode == "weekly":
        m = _WEEK_RE.match(period or "")
        if not m:
            raise HTTPException(422, "weekly period must be an ISO week key like 2026-W51")
        try:
            date.fromisocalendar(int(m.group(1)), int(m.group(2)), 1)
        except ValueError:
            raise HTTPException(422, f"{period} is not an ISO week")
        return period
    if not _YEAR_RE.match(period or ""):
        raise HTTPException(422, f"{mode} period must be a year like 2026")
    return period


def week_starts(period: str) -> tuple[date, date]:
    """(R14 Saturday, pre-R14 Friday) a week's report document is stored under."""
    m = _WEEK_RE.match(period)
    monday = date.fromisocalendar(int(m.group(1)), int(m.group(2)), 1)
    return monday - timedelta(days=2), monday - timedelta(days=3)


async def week_locked(c, dept_id, period: str) -> bool:
    sat, fri = week_starts(period)
    return bool(await c.fetchval(
        "SELECT 1 FROM weekly_documents WHERE kind='report' AND department_id=$1"
        " AND week_start = ANY($2::date[]) AND status='locked'", dept_id, [sat, fri]))


# ── sections ─────────────────────────────────────────────────────────────────

async def sync_department_sections(c, org_id, dept_id, wb_code: str) -> dict:
    """Seed / refresh one department's sections from the catalogue. Sections an
    admin has edited (source='app') are left alone; catalogue sections that are
    gone are deactivated, never deleted (their rows stay)."""
    cfg = catalogue()["departments"].get(wb_code)
    if cfg is None:
        return {"created": 0, "updated": 0, "deactivated": 0}
    build = catalogue().get("build", "")
    created = updated = 0
    keep: dict[str, list[str]] = {}
    for mode in MODES:
        for pos, sec in enumerate(cfg.get(mode) or []):
            if sec.get("task") or not sec.get("id"):
                continue                        # tasks live in `tasks`
            keep.setdefault(mode, []).append(sec["id"])
            title, title_mk = split_bi(sec.get("t"))
            definition = {k: v for k, v in sec.items() if k not in ("id", "t")}
            row = await c.fetchrow(
                "INSERT INTO department_sections(org_id, department_id, mode, section_key, position,"
                " title, title_mk, kind, definition, source)"
                " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)"
                " ON CONFLICT (org_id, department_id, mode, section_key) DO UPDATE SET"
                "   position=EXCLUDED.position, title=EXCLUDED.title, title_mk=EXCLUDED.title_mk,"
                "   kind=EXCLUDED.kind, definition=EXCLUDED.definition, source=EXCLUDED.source,"
                "   is_active=true, updated_at=now()"
                " WHERE department_sections.source LIKE 'workbook%'"
                "   AND (department_sections.definition IS DISTINCT FROM EXCLUDED.definition"
                "        OR department_sections.position IS DISTINCT FROM EXCLUDED.position"
                "        OR department_sections.title IS DISTINCT FROM EXCLUDED.title"
                "        OR NOT department_sections.is_active)"
                " RETURNING (xmax = 0) AS inserted",
                org_id, dept_id, mode, sec["id"], pos, title or sec["id"], title_mk,
                _kind(sec), definition, f"workbook:{build}" if build else "workbook")
            if row is not None:
                if row["inserted"]:
                    created += 1
                else:
                    updated += 1
    live = await c.fetch(
        "SELECT id, mode, section_key FROM department_sections"
        " WHERE department_id=$1 AND source LIKE 'workbook%' AND is_active", dept_id)
    gone = [r["id"] for r in live if r["section_key"] not in keep.get(r["mode"], [])]
    if gone:
        await c.execute("UPDATE department_sections SET is_active=false, updated_at=now()"
                        " WHERE id = ANY($1::uuid[])", gone)
    return {"created": created, "updated": updated, "deactivated": len(gone)}


async def _sections(c, dept_id, mode: str) -> list:
    return await c.fetch(
        "SELECT id, mode, section_key, position, title, title_mk, kind, definition, source, is_active"
        " FROM department_sections WHERE department_id=$1 AND mode=$2 AND is_active"
        " ORDER BY position, section_key", dept_id, mode)


def _section_out(s) -> dict:
    return {"id": str(s["id"]), "mode": s["mode"], "key": s["section_key"],
            "position": s["position"], "title": s["title"], "title_mk": s["title_mk"],
            "kind": s["kind"], "definition": s["definition"], "source": s["source"]}


def _row_out(r) -> dict:
    return {"id": str(r["id"]), "section_id": str(r["section_id"]), "period": r["period_key"],
            "row_ref": r["row_ref"], "position": r["position"], "data": r["data"],
            "source": r["source"],
            "updated_at": r["updated_at"].isoformat() if r["updated_at"] else None}


async def _department(c, actor: dict, dept_id: str):
    uuid_or_422(dept_id, "department_id must be a uuid")
    scope = dept_scope(actor)
    if scope and scope != str(dept_id):
        raise HTTPException(404, "Not found")
    row = await c.fetchrow("SELECT id, code, name, name_mk FROM departments WHERE id=$1", dept_id)
    if row is None:
        raise HTTPException(404, "Not found")
    return row


def wb_code_of(wwf_code: str | None) -> str | None:
    return next((wb for wb, wwf, _en, _mk in WORKBOOK_DEPARTMENTS if wwf == wwf_code), None)


# ── row validation (rows entered in WWF) ─────────────────────────────────────

# Hidden fields the plan calculators keep on a row (app.api.plans): the stable
# key of a cultivation batch and the signature of its calculated values, the
# cultivation reference of a drying batch or harvest. Not typed by a person;
# a row edit keeps them like the row number.
PLAN_FIELDS = {"c_batches": ("key", "gen", "wait"), "d_batches": ("cref", "froom"), "d_harvest": ("cref",)}


def system_fields(section) -> tuple[str, ...]:
    return ("no", "carried_from") + PLAN_FIELDS.get(section["section_key"], ())


def _fields(section) -> dict[str, dict]:
    if section["kind"] == "text":
        return {"text": {"k": "text", "type": "textarea"}}
    out = {f["k"]: f for f in (section["definition"] or {}).get("fields", []) if isinstance(f, dict) and f.get("k")}
    if (section["definition"] or {}).get("num"):
        out.setdefault("no", {"k": "no", "type": "text"})      # the row number (И-n), assigned here
    out.setdefault("carried_from", {"k": "carried_from", "type": "text"})   # set by carry-over
    for k in PLAN_FIELDS.get(section["section_key"], ()):
        out.setdefault(k, {"k": k, "type": "text"})
    return out


# ── numbering and carry-over (Phase 4: the issues register) ──────────────────

_CLOSED = re.compile(r"затвор|closed|заврш|complet|откаж|cancel", re.I)


def _status_field(section) -> dict | None:
    for f in (section["definition"] or {}).get("fields", []):
        if isinstance(f, dict) and f.get("k") == "status" and f.get("opts") \
                and any(_CLOSED.search(o) for o in f["opts"]):
            return f
    return None


def is_open(section, data: dict) -> bool:
    return not _CLOSED.search(str((data or {}).get("status") or ""))


async def next_number(c, section) -> str | None:
    """The next number of a numbered section (the workbook's И-n): one more
    than the highest ever given in this department's section, whatever the
    week — a number is given once and never reused or renumbered."""
    prefix = (section["definition"] or {}).get("num")
    if not prefix:
        return None
    rows = await c.fetch("SELECT data->>'no' AS no FROM register_rows WHERE section_id=$1", section["id"])
    pat = re.compile(rf"^{re.escape(prefix)}-(\d+)$")
    top = max((int(m.group(1)) for r in rows if r["no"] and (m := pat.match(r["no"].strip()))), default=0)
    return f"{prefix}-{top + 1}"


def _num(v: str) -> float:
    return float(v.replace(" ", "").replace(",", "."))


def _amount(v: str) -> float:
    """An MKD amount as the workbooks write it: '1 250 000', '1.250.000,50',
    '1250000.5'. Spaces and dots as thousands separators, a comma as the
    decimal mark when both appear."""
    t = v.replace(" ", "").replace("\u00a0", "")
    if "," in t and "." in t:
        t = t.replace(".", "").replace(",", ".")
    elif "," in t:
        t = t.replace(",", ".")
    elif t.count(".") > 1:
        t = t.replace(".", "")
    return float(t)


def validate_row(section, data: dict) -> dict:
    if not isinstance(data, dict):
        raise HTTPException(422, "data must be an object of field -> value")
    fields = _fields(section)
    if len(data) > MAX_FIELDS:
        raise HTTPException(422, "too many fields")
    out = {}
    for k, v in data.items():
        f = fields.get(k)
        if f is None:
            raise HTTPException(422, f"unknown field '{k}' for section '{section['section_key']}'")
        if v is None:
            v = ""
        if isinstance(v, bool) or not isinstance(v, (str, int, float)):
            raise HTTPException(422, f"field '{k}' must be text or a number")
        v = str(v).strip()
        if len(v) > MAX_VALUE:
            raise HTTPException(422, f"field '{k}' is longer than {MAX_VALUE} characters")
        t = f.get("type") or "text"
        if v and t == "date" and not _DATE_RE.match(v):
            raise HTTPException(422, f"field '{k}' must be a date YYYY-MM-DD")
        if v and t == "date":
            try:
                date.fromisoformat(v)
            except ValueError:
                raise HTTPException(422, f"field '{k}' is not a real date")
        if v and t == "number":
            try:
                n = _num(v)
            except ValueError:
                raise HTTPException(422, f"field '{k}' must be a number")
            if f.get("min") is not None and n < float(f["min"]):
                raise HTTPException(422, f"field '{k}' is below its minimum {f['min']}")
            if f.get("max") is not None and n > float(f["max"]):
                raise HTTPException(422, f"field '{k}' is above its maximum {f['max']}")
        if v and t == "amount":
            try:
                _amount(v)
            except ValueError:
                raise HTTPException(422, f"field '{k}' must be an amount")
        if v and t == "select" and f.get("opts") and v not in f["opts"]:
            raise HTTPException(422, f"'{v}' is not an option of field '{k}'")
        out[k] = v
    return out


# ── applying a workbook weekly file ──────────────────────────────────────────

_PRIO_BACK = {"high": "Висок | High", "normal": "Среден | Medium", "medium": "Среден | Medium",
              "low": "Низок | Low"}


def _scalar_row(d: dict) -> dict:
    return {str(k): ("" if v is None else v if isinstance(v, (str, int, float)) else json.dumps(v, ensure_ascii=False))
            for k, v in d.items() if not str(k).startswith("_")}


def weekly_rows_from_payload(payload: dict) -> dict[str, list[tuple[str, dict]]]:
    """section_key -> [(row_ref, data)] for everything a pp-weekly-dept/2 file
    carries outside its task list: the registers, the key points, the issues
    and next week's plan lines."""
    out: dict[str, list[tuple[str, dict]]] = {}
    for reg in payload.get("report") or []:
        if not isinstance(reg, dict) or not reg.get("id"):
            continue
        rows = []
        for i, r in enumerate(reg.get("rows") or []):
            if isinstance(r, dict):
                ref = r.get("_id") if isinstance(r.get("_id"), str) and not r["_id"].endswith(":") else None
                rows.append((ref or f"{reg['id']}:{i}", _scalar_row(r)))
        out[str(reg["id"])] = rows
    out["key"] = [(f"key:{i}", {"text": t}) for i, t in enumerate(payload.get("highlights") or [])
                  if isinstance(t, str) and t.strip()]
    issues = []
    for i, r in enumerate(payload.get("issues") or []):
        if isinstance(r, dict):
            issues.append((r.get("id") or f"issues:{i}", {
                "no": r.get("no") or "", "issue": r.get("text") or "", "impact": r.get("impact") or "",
                "action": r.get("action") or "", "owner": r.get("owner") or "",
                "due": r.get("due") or "", "pending": "Да | Yes" if r.get("pending") else "",
                "status": r.get("status") or ""}))
    out["issues"] = issues
    planner = payload.get("planner") if isinstance(payload.get("planner"), dict) else {}
    out["next"] = [(f"next:{i}", {
        "task": r.get("title") or "", "start": r.get("start_date") or "", "due": r.get("due_date") or "",
        "owner": r.get("owner") or "", "prio": _PRIO_BACK.get(str(r.get("priority") or "").lower(), "")})
        for i, r in enumerate(planner.get("next_week") or []) if isinstance(r, dict)]
    return out


async def apply_weekly_payload(c, org_id, dept_id, period: str, payload: dict, actor_id) -> dict:
    """Write a weekly workbook file's registers for one department-week. Rows
    the workbook owns (source='workbook') are replaced as a whole; rows entered
    in WWF (source='app') are kept."""
    secs = {s["section_key"]: s for s in await _sections(c, dept_id, "weekly") if s["kind"] != "auto"}
    rows_by_sec = weekly_rows_from_payload(payload)
    await c.execute(
        "DELETE FROM register_rows WHERE department_id=$1 AND period_key=$2 AND source='workbook'"
        " AND section_id = ANY($3::uuid[])", dept_id, period, [s["id"] for s in secs.values()])
    written, unknown = 0, []
    for key, rows in rows_by_sec.items():
        sec = secs.get(key)
        if sec is None:
            if rows:
                unknown.append(key)
            continue
        seen = set()
        for pos, (ref, data) in enumerate(rows):
            if ref in seen:
                ref = f"{ref}#{pos}"
            seen.add(ref)
            await c.execute(
                "INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref,"
                " position, data, source, created_by, updated_by)"
                " VALUES ($1,$2,$3,$4,$5,$6,$7,'workbook',$8,$8)"
                " ON CONFLICT (org_id, section_id, period_key, row_ref) DO UPDATE SET"
                "   position=EXCLUDED.position, data=EXCLUDED.data, source='workbook',"
                "   updated_by=EXCLUDED.updated_by, updated_at=now()",
                org_id, sec["id"], dept_id, period, ref[:200], pos, data, actor_id)
            written += 1
    return {"rows": written, "unknown_sections": sorted(unknown)}


# pp-dept-annual/1 packs -> section modes
YEAR_PACKS = {"annual": "annual", "ops": "ops", "plan": "plan",
              "cultivation_plan": "cplan", "drying_plan": "dplan"}


async def apply_year_payload(c, org_id, dept_id, wb_code: str, period: str, payload: dict, actor_id) -> dict:
    """Write an annual workbook file's year documents for one department-year:
    the annual report, the operational report, the plan / roadmap / budget,
    and Cultivation's / Production's plans. As for a week, the rows the
    workbook owns are replaced as a whole and rows entered in WWF are kept.
    Calculated sections are not stored (WWF calculates them itself)."""
    written, unknown = 0, []
    for pack_key, mode in YEAR_PACKS.items():
        pack = payload.get(pack_key)
        if not isinstance(pack, dict):
            continue
        secs = {s["section_key"]: s for s in await _sections(c, dept_id, mode) if s["kind"] != "auto"}
        await c.execute(
            "DELETE FROM register_rows WHERE department_id=$1 AND period_key=$2 AND source='workbook'"
            " AND section_id = ANY($3::uuid[])", dept_id, period, [s["id"] for s in secs.values()])
        for key, sec_pack in pack.items():
            sec = secs.get(key)
            rows = sec_pack.get("rows") if isinstance(sec_pack, dict) else None
            if not isinstance(rows, list):
                continue
            if sec is None:
                if rows:
                    unknown.append(f"{mode}.{key}")
                continue
            seen = set()
            for pos, r in enumerate(rows):
                if not isinstance(r, dict):
                    continue
                ident = r.get("src") or r.get("id") or r.get("key")
                ref = f"pp-wb:{wb_code}:{ident}" if ident else f"{mode}:{key}:{pos}"
                if ref in seen:
                    ref = f"{ref}#{pos}"
                seen.add(ref)
                data = {k: v for k, v in _scalar_row(r).items() if k not in ("id", "src")}
                await c.execute(
                    "INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref,"
                    " position, data, source, created_by, updated_by)"
                    " VALUES ($1,$2,$3,$4,$5,$6,$7,'workbook',$8,$8)"
                    " ON CONFLICT (org_id, section_id, period_key, row_ref) DO UPDATE SET"
                    "   position=EXCLUDED.position, data=EXCLUDED.data, source='workbook',"
                    "   updated_by=EXCLUDED.updated_by, updated_at=now()",
                    org_id, sec["id"], dept_id, period, str(ref)[:200], pos, data, actor_id)
                written += 1
    return {"rows": written, "unknown_sections": sorted(unknown)}


async def registers_for(c, dept_id, mode: str, period: str) -> list[dict]:
    secs = await _sections(c, dept_id, mode)
    rows = await c.fetch(
        "SELECT * FROM register_rows WHERE department_id=$1 AND period_key=$2"
        " ORDER BY position, created_at", dept_id, period)
    by_sec: dict = {}
    for r in rows:
        by_sec.setdefault(r["section_id"], []).append(_row_out(r))
    return [{**_section_out(s), "rows": by_sec.get(s["id"], [])} for s in secs]


# ── endpoints ────────────────────────────────────────────────────────────────

@router.post("/sections/sync")
async def sync_sections(actor: dict = Depends(require_role(ADMIN))):
    """ADMIN, idempotent: seed or refresh every catalogue department's sections
    for the departments this org has."""
    out = {}
    async with rls(actor) as c:
        depts = {r["code"]: r["id"] for r in await c.fetch("SELECT id, code FROM departments")}
        for wb, wwf, _en, _mk in WORKBOOK_DEPARTMENTS:
            if wwf in depts:
                out[wwf] = await sync_department_sections(c, actor["org_id"], depts[wwf], wb)
    return {"build": catalogue().get("build"), "departments": out}


@router.get("/sections")
async def list_sections(department_id: str, mode: str = "weekly",
                        actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    if mode not in MODES:
        raise HTTPException(422, f"mode must be one of {list(MODES)}")
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        return [_section_out(s) for s in await _sections(c, dept["id"], mode)]


@router.get("/{department_id}/{period}")
async def read_registers(department_id: str, period: str, mode: str = Query("weekly"),
                         actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    if mode not in MODES:
        raise HTTPException(422, f"mode must be one of {list(MODES)}")
    period = check_period(mode, period)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        sections = await registers_for(c, dept["id"], mode, period)
        locked = await week_locked(c, dept["id"], period) if mode == "weekly" else False
    return {"department": {"id": str(dept["id"]), "code": dept["code"], "name": dept["name"],
                           "name_mk": dept["name_mk"]},
            "mode": mode, "period": period, "locked": locked, "sections": sections,
            "links": _links(dept["code"]) if mode == "weekly" else {}}


def _links(dept_code: str) -> dict:
    from app.api.linked import links_of      # linked imports this module
    return links_of(dept_code)


class RowIn(BaseModel):
    section_id: str = Field(max_length=64)
    period: str = Field(max_length=16)
    data: dict
    position: int | None = Field(default=None, ge=0, le=100000)


class RowPatch(BaseModel):
    data: dict | None = None
    position: int | None = Field(default=None, ge=0, le=100000)


async def _writable_section(c, actor: dict, section_id: str):
    uuid_or_422(section_id, "section_id must be a uuid")
    s = await c.fetchrow("SELECT * FROM department_sections WHERE id=$1 AND is_active", section_id)
    scope = dept_scope(actor)
    if s is None or (scope and str(s["department_id"]) != scope):
        raise HTTPException(404, "Not found")
    if s["kind"] == "auto":
        raise HTTPException(422, "this section is calculated, not entered")
    return s


def _refuse_mirrored(row) -> None:
    """A row that mirrors a record of another module (app/api/linked.py)
    leaves the register only when its record leaves the week."""
    if row["source"] == "system":
        raise HTTPException(409, "This row comes from the system record — correct it there, then refresh")


def _record_fields(row) -> tuple[str, ...]:
    """On a mirrored row, the fields its record supplies: not changed here."""
    if row["source"] != "system":
        return ()
    from app.api.linked import owned_fields      # linked imports this module
    return owned_fields(row["row_ref"])


async def _refuse_locked(c, section, period: str) -> None:
    if section["mode"] == "weekly" and await week_locked(c, section["department_id"], period):
        raise HTTPException(409, "This week's report is locked — it is the submitted record")


@router.post("/rows", status_code=201)
async def create_row(body: RowIn, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    async with rls(actor) as c:
        s = await _writable_section(c, actor, body.section_id)
        period = check_period(s["mode"], body.period)
        await _refuse_locked(c, s, period)
        data = validate_row(s, body.data)
        if (s["definition"] or {}).get("num"):
            data["no"] = await next_number(c, s)          # always given here, never typed
        pos = body.position
        if pos is None:
            pos = await c.fetchval(
                "SELECT COALESCE(MAX(position) + 1, 0) FROM register_rows"
                " WHERE section_id=$1 AND period_key=$2", s["id"], period)
        row = await c.fetchrow(
            "INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref,"
            " position, data, source, created_by, updated_by)"
            " VALUES ($1,$2,$3,$4,$5,$6,$7,'app',$8,$8) RETURNING *",
            actor["org_id"], s["id"], s["department_id"], period, str(uuid.uuid4()), pos, data,
            actor["id"])
    return _row_out(row)


async def _row_and_section(c, actor: dict, row_id: str):
    uuid_or_422(row_id, "row id must be a uuid")
    r = await c.fetchrow("SELECT * FROM register_rows WHERE id=$1", row_id)
    scope = dept_scope(actor)
    if r is None or (scope and str(r["department_id"]) != scope):
        raise HTTPException(404, "Not found")
    s = await c.fetchrow("SELECT * FROM department_sections WHERE id=$1", r["section_id"])
    return r, s


@router.patch("/rows/{row_id}")
async def update_row(row_id: str, body: RowPatch, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    async with rls(actor) as c:
        r, s = await _row_and_section(c, actor, row_id)
        await _refuse_locked(c, s, r["period_key"])
        rec = _record_fields(r)
        # the record's values came from the module as they are; only what the person may type is checked
        data = (validate_row(s, {k: v for k, v in body.data.items() if k not in rec})
                if body.data is not None else dict(r["data"] or {}))
        # system fields keep their value: a row's number and carry origin are not edited,
        # nor what a mirrored row takes from its record
        for k in system_fields(s) + rec:
            if k in (r["data"] or {}):
                data[k] = r["data"][k]
            else:
                data.pop(k, None)
        row = await c.fetchrow(
            "UPDATE register_rows SET data=$2, position=COALESCE($3, position), source=$5,"
            " updated_by=$4, updated_at=now() WHERE id=$1 RETURNING *",
            r["id"], data, body.position, actor["id"], "system" if r["source"] == "system" else "app")
    return _row_out(row)


@router.delete("/rows/{row_id}", status_code=204)
async def delete_row(row_id: str, actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    async with rls(actor) as c:
        r, s = await _row_and_section(c, actor, row_id)
        await _refuse_locked(c, s, r["period_key"])
        _refuse_mirrored(r)
        await c.execute("DELETE FROM register_rows WHERE id=$1", r["id"])


def previous_week(period: str) -> str:
    m = _WEEK_RE.match(period)
    monday = date.fromisocalendar(int(m.group(1)), int(m.group(2)), 1)
    return week_key(monday - timedelta(days=7))


@router.post("/{department_id}/{period}/carry")
async def carry_open_rows(department_id: str, period: str,
                          actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    """Bring last week's open rows into this week — the workbook's ↪: every row
    of a register with an open/closed status (the issues, QC's deviations, QA's
    CAPAs …) that is not closed last week and not already here. A carried row
    keeps its key and its number, so it stays one issue across weeks."""
    period = check_period("weekly", period)
    prev = previous_week(period)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        if await week_locked(c, dept["id"], period):
            raise HTTPException(409, "This week's report is locked — it is the submitted record")
        carried = {}
        for s in await _sections(c, dept["id"], "weekly"):
            if s["kind"] != "table" or _status_field(s) is None:
                continue
            here = {r["row_ref"] for r in await c.fetch(
                "SELECT row_ref FROM register_rows WHERE section_id=$1 AND period_key=$2", s["id"], period)}
            rows = await c.fetch(
                "SELECT row_ref, data FROM register_rows WHERE section_id=$1 AND period_key=$2"
                " AND source <> 'system' ORDER BY position, created_at", s["id"], prev)
            pos = await c.fetchval("SELECT COALESCE(MAX(position) + 1, 0) FROM register_rows"
                                   " WHERE section_id=$1 AND period_key=$2", s["id"], period)
            n = 0
            for r in rows:
                if r["row_ref"] in here or not is_open(s, r["data"]):
                    continue
                await c.execute(
                    "INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref,"
                    " position, data, source, created_by, updated_by)"
                    " VALUES ($1,$2,$3,$4,$5,$6,$7,'app',$8,$8)"
                    " ON CONFLICT (org_id, section_id, period_key, row_ref) DO NOTHING",
                    actor["org_id"], s["id"], dept["id"], period, r["row_ref"], pos + n,
                    {**(r["data"] or {}), "carried_from": prev}, actor["id"])
                n += 1
            if n:
                carried[s["section_key"]] = n
    return {"period": period, "from": prev, "carried": carried}


@router.post("/backfill")
async def backfill(actor: dict = Depends(require_role(ADMIN))):
    """ADMIN: replay every archived weekly workbook file (workbook_imports) into
    the registers. Safe to repeat: each department-week's workbook rows are
    replaced, rows entered in WWF are kept. Locked weeks are skipped."""
    done, skipped = 0, []
    async with rls(actor) as c:
        imports = await c.fetch(
            "SELECT id, dept_code, department_id, period_key, payload FROM workbook_imports"
            " WHERE format='pp-weekly-dept/2' AND department_id IS NOT NULL ORDER BY period_key")
        synced = set()
        for imp in imports:
            if imp["department_id"] not in synced:
                code = await c.fetchval("SELECT code FROM departments WHERE id=$1", imp["department_id"])
                wb = wb_code_of(code)
                if wb:
                    await sync_department_sections(c, actor["org_id"], imp["department_id"], wb)
                synced.add(imp["department_id"])
            if not _WEEK_RE.match(imp["period_key"]) or await week_locked(c, imp["department_id"], imp["period_key"]):
                skipped.append({"id": str(imp["id"]), "period": imp["period_key"]})
                continue
            await apply_weekly_payload(c, actor["org_id"], imp["department_id"], imp["period_key"],
                                       imp["payload"], actor["id"])
            done += 1
    return {"applied": done, "skipped": skipped}
