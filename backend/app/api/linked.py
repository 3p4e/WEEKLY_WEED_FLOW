"""Register sections that mirror a record another WWF module owns — Stage 2
of docs/IMPROVEMENT-PLAN-2026-12.md (one source of truth).

Some weekly registers of the department workbooks repeat what WWF already
records in its own modules. The owning module is the record; the register is
the weekly report of it:

    Cultivation · Harvest              ←  cultivation harvests
    Cultivation · IPM                  ←  IPM applications
    QC · Deviations and OOS            ←  OOS investigations (QC LIMS)
    QC · Certificates issued           ←  approved Certificates of Quality

    GET  /registers/links                              which sections are linked
    POST /registers/{dept}/{week}/fill/system          refresh every linked section
    POST /registers/{dept}/{week}/fill/system/{key}    refresh one

A refresh writes one row per owning record, found again by its row_ref
(``sys:<kind>:<record id>``), with source='system'. Rows typed by hand or
imported from a workbook file are not touched, so a department that has not
moved its entry to the module yet loses nothing. A mirrored row whose record
no longer belongs to the week is removed. Mirrored rows are read-only in the
register (registers.update_row / delete_row and the assistant refuse them).

The week is the R14 report week (Saturday → Friday) the register's ISO week
key stands for, on the facility's calendar.
"""
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException

from app.api.registers import _department, _sections, _WEEK_RE, check_period, week_locked
from app.config import settings
from app.db import rls
from app.deps import require_role
from app.roles import ELEVATED_ROLES

router = APIRouter(prefix="/registers", tags=["registers"])


def window(period: str) -> tuple[date, date]:
    """(Saturday, Friday) of the R14 report week of an ISO week key."""
    m = _WEEK_RE.match(period)
    monday = date.fromisocalendar(int(m.group(1)), int(m.group(2)), 1)
    return monday - timedelta(days=2), monday + timedelta(days=4)


def _s(v) -> str:
    return "" if v is None else str(v)


def _num(v) -> str:
    """A number the way the registers keep it: no trailing zeros."""
    if v is None:
        return ""
    f = float(v)
    return str(int(f)) if f == int(f) else f"{f:.3f}".rstrip("0").rstrip(".")


def _room_label(section, code: str | None, name: str | None, name_mk: str | None) -> str:
    """The section's own room option that names this room's code, so the row
    reads like a typed one; the room's bilingual name otherwise."""
    for f in (section["definition"] or {}).get("fields") or []:
        if f.get("k") == "room":
            for opt in f.get("list") or f.get("opts") or []:
                if code and f"({code.lower()})" in opt.lower():
                    return opt
    if not (name or name_mk):
        return _s(code)
    return f"{name_mk} | {name}" if name_mk and name and name_mk != name else _s(name or name_mk)


async def _harvest(c, section, sat: date, fri: date) -> list[tuple[str, dict]]:
    rows = await c.fetch(
        "SELECT h.id, h.lot_code, h.harvested_on, h.plants_harvested, h.wet_weight_g,"
        "       b.code AS batch_code, COALESCE(cv.name, b.strain) AS strain,"
        "       r.code AS room_code, r.name AS room_name, r.name_mk AS room_mk, fr.code AS fr_code"
        " FROM harvests h JOIN plant_batches b ON b.id = h.batch_id"
        " LEFT JOIN cultivars cv ON cv.id = b.cultivar_id"
        " LEFT JOIN rooms r ON r.id = COALESCE(h.room_id, b.room_id)"
        " LEFT JOIN facility_rooms fr ON fr.id = r.facility_room_id"
        " WHERE h.harvested_on BETWEEN $1 AND $2 ORDER BY h.harvested_on, h.created_at", sat, fri)
    return [(f"sys:harvest:{r['id']}", {
        "strain": _s(r["strain"]), "crop": _s(r["batch_code"] or r["lot_code"]),
        "room": _room_label(section, r["fr_code"] or r["room_code"], r["room_name"], r["room_mk"]),
        "date": r["harvested_on"].isoformat(), "plants": _num(r["plants_harvested"]),
        "wet": _num(float(r["wet_weight_g"]) / 1000)}) for r in rows]


async def _ipm(c, section, sat: date, fri: date) -> list[tuple[str, dict]]:
    rows = await c.fetch(
        "SELECT i.id, i.product, i.active_ingredient, i.method, i.dose, i.target, i.phi_days, i.note,"
        "       (i.applied_at AT TIME ZONE $3)::date AS day,"
        "       r.code AS room_code, r.name AS room_name, r.name_mk AS room_mk, fr.code AS fr_code"
        " FROM ipm_applications i LEFT JOIN plant_batches b ON b.id = i.batch_id"
        " LEFT JOIN rooms r ON r.id = COALESCE(i.room_id, b.room_id)"
        " LEFT JOIN facility_rooms fr ON fr.id = r.facility_room_id"
        " WHERE (i.applied_at AT TIME ZONE $3)::date BETWEEN $1 AND $2 ORDER BY i.applied_at",
        sat, fri, settings.snapshot_tz)
    out = []
    for r in rows:
        treat = r["product"] + (f" ({r['active_ingredient']})" if r["active_ingredient"] else "")
        dose = " · ".join(x for x in (_s(r["dose"]), _s(r["method"])) if x)
        out.append((f"sys:ipm:{r['id']}", {
            "room": _room_label(section, r["fr_code"] or r["room_code"], r["room_name"], r["room_mk"]),
            "pest": _s(r["target"]), "obs": _s(r["note"]), "treat": treat, "lot": "", "dose": dose,
            "phi": _num(r["phi_days"]), "date": r["day"].isoformat()}))
    return out


_OOS_KIND = {"OOS": "OOS — надвор од спецификација | OOS — out of specification",
             "OOT": "OOT — надвор од тренд | OOT — out of trend"}
_OOS_PHASE = {"I": "Фаза 1 — лабораторија | Phase 1 — laboratory",
              "II": "Фаза 2 — целосна истрага | Phase 2 — full investigation"}


async def _oos(c, section, sat: date, fri: date) -> list[tuple[str, dict]]:
    """Every investigation that was open at any time in the week: found on or
    before its Friday and not closed before its Saturday."""
    rows = await c.fetch(
        "SELECT id, oos_number, oos_type, batch_id, test_name, specification_value, obtained_value,"
        "       phase, status, disposition, root_cause_description,"
        "       COALESCE(detection_date, (created_at AT TIME ZONE $3)::date) AS opened,"
        "       (closed_at AT TIME ZONE $3)::date AS closed"
        " FROM qc_oos_records"
        " WHERE COALESCE(detection_date, (created_at AT TIME ZONE $3)::date) <= $2"
        "   AND (closed_at IS NULL OR (closed_at AT TIME ZONE $3)::date >= $1)"
        " ORDER BY opened, oos_number", sat, fri, settings.snapshot_tz)
    out = []
    for r in rows:
        closed = r["status"] == "CLOSED"
        desc = _s(r["test_name"])
        if r["obtained_value"] or r["specification_value"]:
            desc += (": " if desc else "") + _s(r["obtained_value"])
            if r["specification_value"]:
                desc += f" (spec {r['specification_value']})"
        out.append((f"sys:oos:{r['id']}", {
            "no": r["oos_number"], "kind": _OOS_KIND.get(r["oos_type"], r["oos_type"]),
            "batch": r["batch_id"], "opened": r["opened"].isoformat(), "desc": desc,
            "cause": _s(r["root_cause_description"]),
            "phase": "Завршена | Finished" if closed else _OOS_PHASE.get(r["phase"], _s(r["phase"])),
            "disp": _s(r["disposition"]),
            "status": ("Затворено | Closed" if closed else
                       "Отворено | Open" if r["status"] == "OPEN" else "Во тек | In progress"),
            "closed": r["closed"].isoformat() if closed and r["closed"] else ""}))
    return out


async def _coq(c, section, sat: date, fri: date) -> list[tuple[str, dict]]:
    rows = await c.fetch(
        "SELECT id, coq_number, batch_id,"
        "       (COALESCE(reviewed_at, compiled_at, updated_at) AT TIME ZONE $3)::date AS day"
        " FROM qc_coq WHERE status='APPROVED'"
        "   AND (COALESCE(reviewed_at, compiled_at, updated_at) AT TIME ZONE $3)::date BETWEEN $1 AND $2"
        " ORDER BY day, coq_number", sat, fri, settings.snapshot_tz)
    return [(f"sys:coq:{r['id']}", {"no": r["coq_number"], "batch": r["batch_id"],
                                    "date": r["day"].isoformat()}) for r in rows]


# department code → section key → (reader, the owning module as a person reads it)
LINKS = {
    "cultivation": {
        "harvest": (_harvest, "Одгледување → Берба | Cultivation → Harvest"),
        "ipm": (_ipm, "Одгледување → IPM | Cultivation → IPM"),
    },
    "qc": {
        "dev": (_oos, "Контрола на квалитет → OOS истраги | Quality Control → OOS investigations"),
        "coq": (_coq, "Контрола на квалитет → Сертификати | Quality Control → Certificates"),
    },
}


def links_of(dept_code: str) -> dict:
    return {k: v[1] for k, v in LINKS.get(dept_code, {}).items()}


@router.get("/links")
async def links(actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    return {code: links_of(code) for code in LINKS}


async def _refresh(c, actor, dept, section, period: str, reader) -> dict:
    sat, fri = window(period)
    want = await reader(c, section, sat, fri)
    have = {r["row_ref"]: r for r in await c.fetch(
        "SELECT id, row_ref, data, source FROM register_rows WHERE section_id=$1 AND period_key=$2",
        section["id"], period)}
    pos = await c.fetchval("SELECT COALESCE(MAX(position) + 1, 0) FROM register_rows"
                           " WHERE section_id=$1 AND period_key=$2", section["id"], period)
    added = updated = 0
    for ref, data in want:
        old = have.get(ref)
        if old is None:
            await c.execute(
                "INSERT INTO register_rows(org_id, section_id, department_id, period_key, row_ref,"
                " position, data, source, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'system',$8,$8)",
                actor["org_id"], section["id"], dept["id"], period, ref, pos, data, actor["id"])
            pos += 1
            added += 1
        elif old["data"] != data or old["source"] != "system":
            await c.execute("UPDATE register_rows SET data=$2, source='system', updated_by=$3,"
                            " updated_at=now() WHERE id=$1", old["id"], data, actor["id"])
            updated += 1
    keep = {ref for ref, _ in want}
    gone = [r["id"] for ref, r in have.items() if r["source"] == "system" and ref not in keep]
    if gone:
        await c.execute("DELETE FROM register_rows WHERE id = ANY($1::uuid[])", gone)
    return {"rows": len(want), "added": added, "updated": updated, "removed": len(gone)}


async def _fill(department_id: str, period: str, actor: dict, only: str | None) -> dict:
    period = check_period("weekly", period)
    async with rls(actor) as c:
        dept = await _department(c, actor, department_id)
        linked = LINKS.get(dept["code"], {})
        if only is not None and only not in linked:
            raise HTTPException(404, "this section is not linked to a system record")
        if await week_locked(c, dept["id"], period):
            raise HTTPException(409, "This week's report is locked — it is the submitted record")
        secs = {s["section_key"]: s for s in await _sections(c, dept["id"], "weekly")}
        out = {}
        for key, (reader, _owner) in linked.items():
            if (only is None or key == only) and key in secs:
                out[key] = await _refresh(c, actor, dept, secs[key], period, reader)
        if only is not None and only not in out:
            raise HTTPException(409, "this department's sections are not set up — sync the sections first")
    return {"period": period, "sections": out}


@router.post("/{department_id}/{period}/fill/system")
async def fill_system(department_id: str, period: str,
                      actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    return await _fill(department_id, period, actor, None)


@router.post("/{department_id}/{period}/fill/system/{section_key}")
async def fill_system_section(department_id: str, period: str, section_key: str,
                              actor: dict = Depends(require_role(*ELEVATED_ROLES))):
    return await _fill(department_id, period, actor, section_key)
