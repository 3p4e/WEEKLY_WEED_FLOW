"""Three-step sign-off of a department's weekly report — Phase 4 / decision D4
(docs/CONSOLIDATION-WORKBOOKS-2026-12.md). Rules: app/signoff.py.

    GET  /reports/documents/{id}/signoff   the three lines, who may sign, the week log, submit checks
    POST /reports/documents/{id}/sign      {step, password, statement?}   — re-authenticated
    POST /reports/documents/{id}/reopen    {reason, password}            — supersedes the signatures
    GET  /reports/documents/signoffs/inbox reports waiting for a line this user may sign

Signing "prepared" is the submission: the report locks, and with it that
week's registers. "reviewed" and "approved" follow on the locked report.
A report that is reopened goes back to draft; its signatures stay on record
as superseded, with the reason, and the week log keeps both events.

The report a sign-off applies to is a department's weekly REPORT whose
department has sign roles in the workbook catalogue. Every other document
(org-wide, plans, departments the workbooks do not cover) keeps the single
lock of POST /reports/documents/{id}/lock.
"""
import asyncio
import re

import asyncpg
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.registers import catalogue, wb_code_of
from app.api.weekwindow import window_iso_week
from app.db import rls, rls_users, tasks_admin_pool, users_admin_pool
from app.deps import dept_scope, is_dept_scoped_role, require_role, uuid_or_404
from app.notify import safe_emit
from app.roles import ELEVATED_ROLES, EXECUTIVE_ROLES
from app.security import verify_password
from app.signoff import STEPS, lines_for, may_sign, next_step
from app.worktime import facility_today

router = APIRouter(prefix="/reports/documents", tags=["signoff"])

STATEMENTS = {
    "prepared": "Го подготвив и го поднесувам овој извештај | I prepared this report and submit it",
    "reviewed": "Го прегледав овој извештај | I reviewed this report",
    "approved": "Го одобрувам овој извештај | I approve this report",
}
REOPEN_MIN = 10   # non-space characters in a reopen reason, as in the workbooks


def doc_week(week_start) -> str:
    """The ISO week key a report is numbered by (R14, and legacy Fri->Thu too)."""
    y, w = window_iso_week(week_start)
    return f"{y}-W{w:02d}"


class SignIn(BaseModel):
    step: str
    password: str = Field(min_length=1, max_length=200)
    statement: str | None = Field(default=None, max_length=500)


class ReopenIn(BaseModel):
    reason: str = Field(min_length=1, max_length=1000)
    password: str = Field(min_length=1, max_length=200)


async def _reauthenticate(user: dict, password: str):
    """The signer re-enters their own password at the moment of signing
    (the Annex 11 §14 idiom of app/api/qc/signatures.py)."""
    prof = await users_admin_pool().fetchrow(
        "SELECT full_name, password_hash FROM profiles WHERE id=$1 AND org_id=$2"
        " AND is_deleted=false AND is_active", user["id"], user["org_id"])
    if prof is None or not await asyncio.to_thread(verify_password, password, prof["password_hash"]):
        raise HTTPException(401, "Not signed — re-authentication failed")
    return prof


async def _doc_and_lines(c, doc_id: str):
    doc = await c.fetchrow(
        "SELECT d.id, d.kind, d.status, d.week_start, d.week_end, d.department_id, d.content,"
        "       dep.code AS dept_code, dep.name AS dept_name, dep.name_mk AS dept_name_mk"
        " FROM weekly_documents d LEFT JOIN departments dep ON dep.id = d.department_id"
        " WHERE d.id=$1", doc_id)
    if doc is None:
        raise HTTPException(404, "Document not found")
    lines = None
    if doc["kind"] == "report" and doc["department_id"] is not None:
        wb = wb_code_of(doc["dept_code"])
        cfg = catalogue()["departments"].get(wb) if wb else None
        lines = lines_for(cfg.get("sign")) if cfg else None
    return doc, lines


def signoff_applies(lines) -> bool:
    return lines is not None


def _eligible_lines(user: dict, doc, lines) -> list[dict]:
    return [ln for ln in (lines or [])
            if may_sign(user, ln, doc["dept_code"], str(doc["department_id"]))[0]]


async def read_guard(c, user: dict, doc_id) -> None:
    """For the document routes that read a report by id (exports): the
    department scope, widened to the report's signers."""
    doc, lines = await _doc_and_lines(c, doc_id)
    _guard_read(user, doc, lines)


def _guard_read(user: dict, doc, lines) -> None:
    """A dept-scoped manager reads their own department's report — and any
    report they are one of the signers of (QA reviews every department)."""
    if not is_dept_scoped_role(user):
        return
    scope = dept_scope(user)
    if scope and str(doc["department_id"] or "") == scope:
        return
    if _eligible_lines(user, doc, lines):
        return
    raise HTTPException(403, "Document is outside your department scope")


async def _active(c, doc_id) -> dict:
    rows = await c.fetch(
        "SELECT * FROM document_signoffs WHERE document_id=$1 AND superseded_at IS NULL", doc_id)
    return {r["step"]: r for r in rows}


def _sig_out(r) -> dict | None:
    if r is None:
        return None
    return {"id": str(r["id"]), "step": r["step"], "signer_id": str(r["signer_id"]),
            "signer_name": r["signer_name"], "signer_role": r["signer_role"],
            "role_label": r["role_label"], "statement": r["statement"],
            "signed_at": r["signed_at"].isoformat(),
            "superseded_at": r["superseded_at"].isoformat() if r["superseded_at"] else None,
            "superseded_reason": r["superseded_reason"]}


async def submit_checks(c, doc) -> list[str]:
    """The workbook's checks before submission (non-blocking): blocked tasks
    without a reason, tasks past their due date, and open issues with neither
    a resolution date nor "date pending"."""
    out = []
    today = facility_today()
    content = doc["content"] or {}
    for t in content.get("tasks") or []:
        title = t.get("title") or "?"
        if t.get("status") == "stuck" and not (t.get("blocker_reason") or "").strip():
            out.append(f"Blocked without a reason | Блокирана без причина: {title}")
        due = t.get("due_date")
        if due and t.get("status") not in ("completed", "postponed") and due < today.isoformat():
            out.append(f"Past its due date and not closed | Рокот е поминат, а не е затворена: {title}")
    period = doc_week(doc["week_start"])
    rows = await c.fetch(
        "SELECT r.data FROM register_rows r JOIN department_sections s ON s.id = r.section_id"
        " WHERE r.department_id=$1 AND r.period_key=$2 AND s.section_key='issues' AND s.mode='weekly'",
        doc["department_id"], period)
    for r in rows:
        d = r["data"] or {}
        closed = re.search(r"затвор|closed", str(d.get("status") or ""), re.I)
        pending = re.search(r"да|yes", str(d.get("pending") or ""), re.I)
        if not closed and not (d.get("due") or "").strip() and not pending:
            out.append(f"Issue with no resolution date | Проблем без рок: "
                       f"{(d.get('no') or '').strip()} {(d.get('issue') or '').strip()[:80]}".strip())
    return out


async def _events(c, doc_id) -> list[dict]:
    rows = await c.fetch("SELECT * FROM document_events WHERE document_id=$1 ORDER BY created_at", doc_id)
    return [{"action": r["action"], "actor_id": str(r["actor_id"]), "actor_name": r["actor_name"],
             "reason": r["reason"], "detail": r["detail"], "at": r["created_at"].isoformat()} for r in rows]


@router.get("/signoffs/inbox")
async def inbox(user: dict = Depends(require_role(*ELEVATED_ROLES))):
    """Department reports waiting for a line this user may sign: the next
    unsigned line of each draft-or-locked report of the last eight weeks."""
    since = facility_today() - timedelta(weeks=8)
    out = []
    async with rls(user) as c:
        docs = await c.fetch(
            "SELECT d.id FROM weekly_documents d WHERE d.kind='report' AND d.department_id IS NOT NULL"
            " AND d.week_start >= $1 ORDER BY d.week_start DESC", since)
        for d in docs:
            doc, lines = await _doc_and_lines(c, d["id"])
            if not lines:
                continue
            active = await _active(c, doc["id"])
            step = next_step(active)
            if step is None:
                continue
            line = next(ln for ln in lines if ln["step"] == step)
            if not may_sign(user, line, doc["dept_code"], str(doc["department_id"]))[0]:
                continue
            if any(str(s["signer_id"]) == str(user["id"]) for s in active.values()):
                continue                                   # four-eyes: already signed a line
            out.append({"document_id": str(doc["id"]), "department": doc["dept_code"],
                        "department_id": str(doc["department_id"]),
                        "department_name": doc["dept_name"], "department_name_mk": doc["dept_name_mk"],
                        "week_start": doc["week_start"].isoformat(), "week": doc_week(doc["week_start"]),
                        "status": doc["status"], "step": step, "label": line["label"]})
    return out


@router.get("/{doc_id}/signoff")
async def signoff_state(doc_id: str, user: dict = Depends(require_role(*ELEVATED_ROLES))):
    uuid_or_404(doc_id, "Document not found")
    async with rls(user) as c:
        doc, lines = await _doc_and_lines(c, doc_id)
        _guard_read(user, doc, lines)
        if not lines:
            return {"applies": False, "status": doc["status"], "lines": [], "events": await _events(c, doc_id)}
        active = await _active(c, doc_id)
        mine = {str(s["signer_id"]) for s in active.values()}
        nxt = next_step(active)
        out_lines = []
        for ln in lines:
            ok, why = may_sign(user, ln, doc["dept_code"], str(doc["department_id"]))
            if ok and str(user["id"]) in mine:
                ok, why = False, "you have already signed a line of this report"
            if ok and ln["step"] != nxt:
                ok, why = False, ("already signed" if ln["step"] in active else "the previous line is not signed yet")
            out_lines.append({**{k: ln[k] for k in ("step", "label", "workbook_role", "roles")},
                              "signoff": _sig_out(active.get(ln["step"])),
                              "can_sign": ok, "why": why or None})
        history = await c.fetch(
            "SELECT * FROM document_signoffs WHERE document_id=$1 AND superseded_at IS NOT NULL"
            " ORDER BY signed_at", doc_id)
        return {"applies": True, "status": doc["status"], "next_step": nxt, "lines": out_lines,
                "statements": STATEMENTS,
                "checks": await submit_checks(c, doc) if doc["status"] == "draft" else [],
                "superseded": [_sig_out(r) for r in history],
                "can_reopen": doc["status"] == "locked" and _may_reopen(user, active),
                "events": await _events(c, doc_id)}


def _may_reopen(user: dict, active: dict) -> bool:
    """QA or an executive may always reopen. Otherwise the last person who
    signed may withdraw their own step while nothing later stands on it: the
    preparer before the review, the reviewer before the approval. Nobody
    undoes someone else's signature alone. After approval: QA or an
    executive only — an approved report is reopened by the quality unit."""
    if user["role"] in ("QA_MGR", *EXECUTIVE_ROLES):
        return True
    if "approved" in active:
        return False
    last = active.get("reviewed") or active.get("prepared")
    return bool(last and str(last["signer_id"]) == str(user["id"]))


@router.post("/{doc_id}/sign", status_code=201)
async def sign(doc_id: str, body: SignIn, user: dict = Depends(require_role(*ELEVATED_ROLES))):
    uuid_or_404(doc_id, "Document not found")
    if body.step not in STEPS:
        raise HTTPException(422, f"step must be one of {list(STEPS)}")
    prof = await _reauthenticate(user, body.password)
    async with rls(user) as c:
        doc, lines = await _doc_and_lines(c, doc_id)
        _guard_read(user, doc, lines)
        if not lines:
            raise HTTPException(409, "This document has no three-step sign-off — it is locked as one step")
        line = next(ln for ln in lines if ln["step"] == body.step)
        ok, why = may_sign(user, line, doc["dept_code"], str(doc["department_id"]))
        if not ok:
            raise HTTPException(403, f"Not signed — {why}")
        active = await _active(c, doc_id)
        if body.step in active:
            raise HTTPException(409, f"The {body.step} line is already signed")
        if next_step(active) != body.step:
            raise HTTPException(409, f"Not signed — the {next_step(active)} line comes first")
        if any(str(s["signer_id"]) == str(user["id"]) for s in active.values()):
            raise HTTPException(409, "Not signed — one person signs one line of a report (four-eyes)")
        if body.step == "prepared" and doc["status"] != "draft":
            raise HTTPException(409, "The report is already submitted")
        if body.step != "prepared" and doc["status"] != "locked":
            raise HTTPException(409, "The report is not submitted yet")
        checks = await submit_checks(c, doc) if body.step == "prepared" else []
        statement = (body.statement or "").strip() or STATEMENTS[body.step]
        try:
            row = await c.fetchrow(
                "INSERT INTO document_signoffs(org_id, document_id, department_id, step, role_label,"
                " signer_id, signer_name, signer_role, statement) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"
                " RETURNING *",
                user["org_id"], doc_id, doc["department_id"], body.step, line["label"],
                user["id"], prof["full_name"] or "", user["role"], statement)
        except asyncpg.UniqueViolationError:      # someone signed this line a moment ago
            raise HTTPException(409, f"The {body.step} line was just signed by someone else — reload")
        if body.step == "prepared":
            locked = await c.fetchval(
                "UPDATE weekly_documents SET status='locked', locked_by=$2, locked_at=now(), updated_at=now()"
                " WHERE id=$1 AND status='draft' RETURNING id", doc_id, user["id"])
            if locked is None:
                raise HTTPException(409, "The report changed while signing — reload and try again")
        await c.execute(
            "INSERT INTO document_events(org_id, document_id, action, actor_id, actor_name, detail)"
            " VALUES ($1,$2,'signed',$3,$4,$5)",
            user["org_id"], doc_id, user["id"], prof["full_name"] or "",
            {"step": body.step, "label": line["label"], "checks": len(checks)})
        await _notify_next(c, user, doc, lines, body.step)
    return {"signoff": _sig_out(row), "checks": checks,
            "status": "locked" if body.step == "prepared" else doc["status"]}


async def _notify_next(c, user: dict, doc, lines, signed: str) -> None:
    """Tell whoever may sign the next line that the report is waiting."""
    idx = STEPS.index(signed)
    if idx + 1 >= len(STEPS):
        return
    nxt = lines[idx + 1]
    try:
        async with rls_users(user) as uc:
            profs = await uc.fetch(
                "SELECT id, role, department_id FROM profiles"
                " WHERE org_id=$1 AND is_deleted=false AND is_active=true", user["org_id"])
        rcpts = [(str(p["id"]), "report") for p in profs
                 if may_sign(dict(p), nxt, doc["dept_code"], str(doc["department_id"]))[0]]
        await safe_emit(c, user, verb="report_signed", object_type="document", object_id=str(doc["id"]),
                        recipients=rcpts, department_id=doc["department_id"],
                        params={"step": signed, "next": nxt["step"], "week_start": str(doc["week_start"]),
                                "department": doc["dept_code"]})
    except Exception:
        pass


@router.post("/{doc_id}/reopen")
async def reopen(doc_id: str, body: ReopenIn, user: dict = Depends(require_role(*ELEVATED_ROLES))):
    """Back to draft with a reason (≥10 characters, as the workbooks ask).
    The active signatures are superseded, not deleted, and the week log keeps
    the reopening. A locked report is immutable to the app role (RLS), so the
    reopen runs on the privileged pool, in one transaction, after every check
    has passed here."""
    uuid_or_404(doc_id, "Document not found")
    reason = body.reason.strip()
    if len(re.sub(r"\s", "", reason)) < REOPEN_MIN:
        raise HTTPException(422, f"Give a reason of at least {REOPEN_MIN} characters")
    prof = await _reauthenticate(user, body.password)
    async with rls(user) as c:
        doc, lines = await _doc_and_lines(c, doc_id)
        _guard_read(user, doc, lines)
        if not lines:
            raise HTTPException(409, "This document has no three-step sign-off")
        if doc["status"] != "locked":
            raise HTTPException(409, "The report is not submitted")
        active = await _active(c, doc_id)
        if not _may_reopen(user, active):
            raise HTTPException(403, "An approved report is reopened by QA or an executive;"
                                     " before approval also by the person who prepared it")
    async with tasks_admin_pool().acquire() as a:
        async with a.transaction():
            # the audit trigger attributes the change to the acting user
            await a.execute("SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true)",
                            str(user["org_id"]), str(user["id"]))
            done = await a.fetchval(
                "UPDATE weekly_documents SET status='draft', locked_by=NULL, locked_at=NULL, updated_at=now()"
                " WHERE id=$1 AND org_id=$2 AND status='locked' RETURNING id", doc_id, user["org_id"])
            if done is None:
                raise HTTPException(409, "The report changed — reload and try again")
            # The permission is decided again on the signatures as they stand
            # now, with the report row held: a line signed between the check
            # above and this transaction must not be swept away by someone who
            # may no longer reopen.
            now_active = {r["step"]: r for r in await a.fetch(
                "SELECT * FROM document_signoffs WHERE document_id=$1 AND org_id=$2 AND superseded_at IS NULL",
                doc_id, user["org_id"])}
            if not _may_reopen(user, now_active):
                raise HTTPException(409, "The report was signed further meanwhile — reload and try again")
            n = await a.fetchval(
                "WITH s AS (UPDATE document_signoffs SET superseded_at=now(), superseded_by=$3,"
                " superseded_reason=$4 WHERE document_id=$1 AND org_id=$2 AND superseded_at IS NULL"
                " RETURNING 1) SELECT count(*) FROM s", doc_id, user["org_id"], user["id"], reason)
            await a.execute(
                "INSERT INTO document_events(org_id, document_id, action, actor_id, actor_name, reason, detail)"
                " VALUES ($1,$2,'reopened',$3,$4,$5,$6)",
                user["org_id"], doc_id, user["id"], prof["full_name"] or "", reason, {"superseded": n})
    await _notify_reopened(user, doc, lines, [r["signer_id"] for r in now_active.values()], reason)
    return {"status": "draft", "superseded": n}


async def _notify_reopened(user: dict, doc, lines, signers, reason: str) -> None:
    """A reopened report is a draft again and its signatures no longer stand:
    tell everyone who had signed it, and whoever prepares it (the work is
    theirs again). The reopening is already committed; a failure here costs
    the notification only."""
    try:
        async with rls_users(user) as uc:
            profs = await uc.fetch(
                "SELECT id, role, department_id FROM profiles"
                " WHERE org_id=$1 AND is_deleted=false AND is_active=true", user["org_id"])
        rcpts = [(str(s), "report") for s in signers]
        rcpts += [(str(p["id"]), "report") for p in profs
                  if may_sign(dict(p), lines[0], doc["dept_code"], str(doc["department_id"]))[0]]
        async with rls(user) as c:
            await safe_emit(c, user, verb="report_reopened", object_type="document", object_id=str(doc["id"]),
                            recipients=rcpts, department_id=doc["department_id"],
                            params={"week_start": str(doc["week_start"]), "department": doc["dept_code"],
                                    "reason": reason[:300]})
    except Exception:
        pass
