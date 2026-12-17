"""POST /workbook/import — the department workbooks' delivery end (Phase 1 of
docs/CONSOLIDATION-WORKBOOKS-2026-12.md).

The fixtures mirror the real exporters, `mgmtJSON()` and `annualJSON()` in
CoA_TRACK docs/departments/workbook/template.html: `planner.this_week` rows are
`cleanT` output, `next_week` rows have no external_ref, and the annual file's
`calculated` is an object rather than a timestamp."""
from tests.conftest import create_user, login_and_set_password


def _task(ref="t1", **over):
    t = {
        "external_ref": f"pp-wb:qc:{ref}", "title": f"Task {ref}", "status": "ongoing",
        "status_label": "Во тек | In progress", "priority": "normal",
        "task_type": "SOP / документ | SOP / document", "area": "", "project": "",
        "owner": "QC Manager", "helpers": "", "week_start": "2026-12-14",
        "start_date": "2026-12-14", "due_date": "2026-12-18", "completed_date": None,
        "progress": 40, "days": [], "outcome": "", "blocker_reason": "", "depends_on": "",
        "tags": ["sop"], "reference_code": "", "carried": False, "carry_over_weeks": 0,
        "overdue": False, "subtasks": {"total": 2, "done": 1}, "description": "Draft it",
        "why": "Audit finding", "checklist": [{"text": "Annex A", "done": True},
                                              {"text": "Annex B", "done": False}],
        "notes": "", "attributes": {},
    }
    t.update(over)
    return t


def _weekly(code="qc", week="2026-W51", generated="2026-12-17T10:00:00.000Z",
            status="draft", tasks=None, next_week=None):
    return {
        "format": "pp-weekly-dept/2", "source": "pp-workbook/1", "build": "2026.12.12-1",
        "generated": generated,
        "department": {"code": code, "mk": "Контрола на квалитет", "en": "Quality Control"},
        "week": {"key": week, "report": {"from": "2026-12-14", "to": "2026-12-20"},
                 "plan": {"from": "2026-12-21", "to": "2026-12-27"}, "label": "W51 2026"},
        "status": status, "submitted": "2026-12-18T13:00:00.000Z" if status == "submitted" else None,
        "signatures": {"prepared": "QC Manager", "reviewed": "", "approved": "",
                       "roles": ["Prepared", "Reviewed", "Approved"], "typed": True},
        "highlights": ["One thing went well"], "issues": [], "report": [],
        "planner": {"this_week": [_task()] if tasks is None else tasks,
                    "next_week": next_week or [{"title": "Plan line", "status": "pending",
                                                "priority": "normal", "start_date": None,
                                                "due_date": None, "owner": ""}]},
        "summary": {"tasks": 1, "completed": 0, "overdue": 0, "blocked": 0}, "log": [],
    }


def _annual(code="qc", year=2026, generated="2026-12-17T10:00:00.000Z"):
    return {
        "format": "pp-dept-annual/1", "source": "pp-workbook/1", "generated": generated,
        "department": {"code": code, "mk": "КК", "en": "QC"}, "year": year,
        "plan_year": year + 1, "eur": 61.5, "vat": 18,
        "prepared": {"role": "QC Manager", "name": ""},
        "calculated": {"tasks": 10, "completed": 8},
        "weeks": [{"week": "2026-W51", "submitted": True, "tasks": 1, "completed": 0,
                   "overdue": 0, "blocked": 0, "issues_open": 0}],
        "annual": {}, "ops": {}, "plan": {},
    }


async def _departments(org, *codes):
    from app.db import tasks_admin_pool
    out = {}
    for code in codes:
        out[code] = str(await tasks_admin_pool().fetchval(
            "INSERT INTO departments(org_id, code, name) VALUES ($1,$2,$2) RETURNING id",
            org["org_id"], code))
    return out


async def _wb_tasks(client, headers):
    r = await client.get("/tasks?include_archived=true", headers=headers)
    assert r.status_code == 200, r.text
    return {t["external_ref"]: t for t in r.json() if (t.get("external_ref") or "").startswith("pp-wb:")}


async def test_weekly_import_creates_tasks_and_archives_file(client, admin_headers, org):
    depts = await _departments(org, "qc")
    done = _task("t2", status="completed", completed_date=None, due_date=None,
                 task_type="Отстапување / OOS | Deviation / OOS", priority="high")
    r = await client.post("/workbook/import", json=_weekly(tasks=[_task(), done]),
                          headers=admin_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["format"] == "pp-weekly-dept/2" and body["period"] == "2026-W51"
    assert body["department"] == "qc" and body["wwf_department"] == "qc"
    assert body["replaced"] is False
    assert body["tasks"]["created"] == 2 and body["tasks"]["skipped"] == []

    tasks = await _wb_tasks(client, admin_headers)
    assert set(tasks) == {"pp-wb:qc:t1", "pp-wb:qc:t2"}       # the next_week plan line is not a task
    t1 = tasks["pp-wb:qc:t1"]
    assert t1["task_type"] == "sop" and t1["priority"] == "medium"
    assert str(t1["department_id"]) == depts["qc"]
    assert "Why: Audit finding" in t1["description"]
    assert "SOP / document" in t1["tags"]                     # the workbook label survives
    assert t1["subtask_count"] == 2
    t2 = tasks["pp-wb:qc:t2"]
    assert t2["task_type"] == "capa" and t2["status"] == "completed"
    assert t2["completed_date"] == "2026-12-20"               # fell back to the report window's end

    r = await client.get(f"/workbook/imports/{body['id']}", headers=admin_headers)
    assert r.status_code == 200, r.text
    archived = r.json()
    assert archived["payload"]["highlights"] == ["One thing went well"]
    assert archived["payload"]["planner"]["next_week"][0]["title"] == "Plan line"
    assert archived["tasks_created"] == 2 and archived["status"] == "draft"


async def test_reimport_is_idempotent_and_counts_replacement(client, admin_headers, org):
    await _departments(org, "qc")
    r = await client.post("/workbook/import", json=_weekly(), headers=admin_headers)
    assert r.status_code == 200, r.text
    r = await client.post("/workbook/import",
                          json=_weekly(generated="2026-12-17T11:00:00.000Z", status="submitted"),
                          headers=admin_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["replaced"] is True and body["status"] == "submitted"
    assert body["tasks"]["created"] == 0 and body["tasks"]["updated"] == 1
    assert len(await _wb_tasks(client, admin_headers)) == 1

    rows = (await client.get("/workbook/imports?department=qc", headers=admin_headers)).json()
    assert len(rows) == 1 and rows[0]["replaced_count"] == 1


async def test_may_replace_rules(client, admin_headers, org):
    await _departments(org, "qc")
    r = await client.post("/workbook/import",
                          json=_weekly(status="submitted", generated="2026-12-17T10:00:00Z"),
                          headers=admin_headers)
    assert r.status_code == 200, r.text

    # an older file never replaces a newer one
    r = await client.post("/workbook/import",
                          json=_weekly(status="submitted", generated="2026-12-16T10:00:00Z"),
                          headers=admin_headers)
    assert r.status_code == 409 and "older" in r.json()["detail"]

    # a draft does not replace a submitted file …
    r = await client.post("/workbook/import",
                          json=_weekly(status="draft", generated="2026-12-17T12:00:00Z"),
                          headers=admin_headers)
    assert r.status_code == 409 and "draft" in r.json()["detail"]

    # … a file without a `generated` stamp cannot be ordered at all …
    no_stamp = _weekly(status="submitted")
    del no_stamp["generated"]
    r = await client.post("/workbook/import", json=no_stamp, headers=admin_headers)
    assert r.status_code == 409

    # … unless the caller forces it
    r = await client.post("/workbook/import?force=true",
                          json=_weekly(status="draft", generated="2026-12-17T12:00:00Z"),
                          headers=admin_headers)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "draft" and r.json()["replaced"] is True


async def test_annual_file_is_archived_without_tasks(client, admin_headers, org):
    await _departments(org, "qc")
    r = await client.post("/workbook/import", json=_annual(), headers=admin_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["format"] == "pp-dept-annual/1" and body["period"] == "2026"
    assert body["tasks"] == {"created": 0, "updated": 0, "skipped": []}
    got = (await client.get(f"/workbook/imports/{body['id']}", headers=admin_headers)).json()
    assert got["payload"]["calculated"] == {"tasks": 10, "completed": 8}
    assert got["generated_at"] is not None                    # from `generated`, not `calculated`


async def test_department_without_wwf_counterpart_imports_unassigned(client, admin_headers, org):
    """A code the org has no department for (here qp, before any sync) imports
    without a department; the file is still archived."""
    r = await client.post("/workbook/import",
                          json=_weekly(code="qp", tasks=[_task("q1", external_ref="pp-wb:qp:q1")]),
                          headers=admin_headers)
    assert r.status_code == 200, r.text
    assert r.json()["wwf_department"] is None
    t = (await _wb_tasks(client, admin_headers))["pp-wb:qp:q1"]
    assert t["department_id"] is None


async def test_workbook_aliases_resolve_to_wwf_departments(client, admin_headers, org):
    depts = await _departments(org, "tooling")
    r = await client.post("/workbook/import",
                          json=_weekly(code="maintenance",
                                       tasks=[_task("m1", external_ref="pp-wb:maintenance:m1",
                                                    task_type="Калибрација | Calibration")]),
                          headers=admin_headers)
    assert r.status_code == 200, r.text
    assert r.json()["wwf_department"] == "tooling"
    t = (await _wb_tasks(client, admin_headers))["pp-wb:maintenance:m1"]
    assert str(t["department_id"]) == depts["tooling"] and t["task_type"] == "validation"


async def test_bad_files_are_422(client, admin_headers, org):
    r = await client.post("/workbook/import", json={"format": "pp-weekly-dept/1"}, headers=admin_headers)
    assert r.status_code == 422
    bad = _weekly()
    del bad["week"]
    r = await client.post("/workbook/import", json=bad, headers=admin_headers)
    assert r.status_code == 422
    bad = _weekly()
    bad["department"] = {}
    r = await client.post("/workbook/import", json=bad, headers=admin_headers)
    assert r.status_code == 422
    r = await client.get("/workbook/imports/not-a-uuid", headers=admin_headers)
    assert r.status_code == 422


async def test_scoped_manager_imports_only_own_department(client, admin_headers, org):
    depts = await _departments(org, "qc", "cultivation")
    # the admin files QC's week
    r = await client.post("/workbook/import", json=_weekly(), headers=admin_headers)
    qc_import = r.json()["id"]

    user, otp = await create_user(client, admin_headers, role="CU_MGR",
                                  department_id=depts["cultivation"])
    headers = {"Authorization": f"Bearer {await login_and_set_password(client, user['username'], otp)}"}

    r = await client.post("/workbook/import", json=_weekly(code="qc"), headers=headers)
    assert r.status_code == 403
    r = await client.post("/workbook/import", json=_weekly(code="qp"), headers=headers)
    assert r.status_code == 403                               # unresolvable cannot be shown to be theirs

    own = _weekly(code="cultivation", tasks=[_task("c1", external_ref="pp-wb:cultivation:c1")])
    r = await client.post("/workbook/import", json=own, headers=headers)
    assert r.status_code == 200, r.text

    rows = (await client.get("/workbook/imports", headers=headers)).json()
    assert [x["dept_code"] for x in rows] == ["cultivation"]  # QC's import is not visible
    r = await client.get(f"/workbook/imports/{qc_import}", headers=headers)
    assert r.status_code == 404


async def test_plain_user_cannot_import(client, admin_headers, org):
    user, otp = await create_user(client, admin_headers, role="USER")
    headers = {"Authorization": f"Bearer {await login_and_set_password(client, user['username'], otp)}"}
    r = await client.post("/workbook/import", json=_weekly(), headers=headers)
    assert r.status_code == 403


# ── Phase 2: D1 department catalogue, D2 R14 week window ────────────────────

async def test_department_catalogue_and_sync(client, admin_headers, org):
    """D1: WWF keeps its codes and gains qp + procurement. The sync endpoint
    creates whatever the org lacks, is idempotent, and only renames when asked."""
    from app.db import tasks_admin_pool
    await tasks_admin_pool().execute(
        "INSERT INTO departments(org_id, code, name) VALUES ($1,'qc','QC')", org["org_id"])

    cat = (await client.get("/workbook/departments", headers=admin_headers)).json()
    assert [d["workbook_code"] for d in cat] == ["qc", "qa", "qp", "cultivation", "production",
                                                 "fertigation", "warehouse", "procurement",
                                                 "maintenance"]
    assert {d["code"]: d["department_id"] is not None for d in cat}["qc"] is True
    assert sum(d["department_id"] is not None for d in cat) == 1

    r = await client.post("/workbook/departments/sync", headers=admin_headers)
    assert r.status_code == 200, r.text
    assert len(r.json()["created"]) == 8 and r.json()["renamed"] == []
    r = await client.post("/workbook/departments/sync", headers=admin_headers)
    assert r.json() == {"created": [], "renamed": []}          # idempotent
    r = await client.post("/workbook/departments/sync?align_names=true", headers=admin_headers)
    assert r.json()["renamed"] == ["qc"]                       # 'QC' -> 'Quality Control'

    cat = (await client.get("/workbook/departments", headers=admin_headers)).json()
    assert all(d["department_id"] for d in cat)
    assert next(d for d in cat if d["code"] == "qc")["org_name"] == "Quality Control"

    # a QP workbook file now lands in the QP department
    qp = next(d for d in cat if d["code"] == "qp")["department_id"]
    r = await client.post("/workbook/import",
                          json=_weekly(code="qp", tasks=[_task("q9", external_ref="pp-wb:qp:q9")]),
                          headers=admin_headers)
    assert r.json()["wwf_department"] == "qp"
    t = (await _wb_tasks(client, admin_headers))["pp-wb:qp:q9"]
    assert str(t["department_id"]) == qp


async def test_department_sync_is_admin_only(client, admin_headers, org):
    user, otp = await create_user(client, admin_headers, role="CU_MGR")
    headers = {"Authorization": f"Bearer {await login_and_set_password(client, user['username'], otp)}"}
    r = await client.post("/workbook/departments/sync", headers=headers)
    assert r.status_code == 403
    r = await client.get("/workbook/departments", headers=headers)
    assert r.status_code == 200                                # reading the catalogue is fine


async def test_pre_r14_document_stays_readable(client, admin_headers, org):
    """D2: compiles now write the R14 Saturday; a document stored under the
    retired Fri→Thu Friday must still open, and an R14 document of the same
    week wins over it."""
    from datetime import date
    from app.db import tasks_admin_pool
    ref = date(2026, 12, 9)                       # a Wednesday
    legacy_fri, r14_sat = date(2026, 12, 4), date(2026, 12, 5)
    pool = tasks_admin_pool()
    await pool.execute(
        "INSERT INTO weekly_documents(org_id, kind, week_start, week_end, content, status)"
        " VALUES ($1,'report',$2,$3,'{\"legacy\": true}','locked')",
        org["org_id"], legacy_fri, date(2026, 12, 10))

    r = await client.get("/reports/documents", params={"kind": "report", "ref_date": ref.isoformat()},
                         headers=admin_headers)
    assert r.status_code == 200, r.text
    assert r.json()["week_start"] == legacy_fri.isoformat()
    st = (await client.get("/reports/documents/status",
                           params={"kind": "report", "ref_date": ref.isoformat()},
                           headers=admin_headers)).json()
    assert st["week_start"] == r14_sat.isoformat() and st["org_wide"]["status"] == "locked"

    await pool.execute(
        "INSERT INTO weekly_documents(org_id, kind, week_start, week_end, content)"
        " VALUES ($1,'report',$2,$3,'{}')", org["org_id"], r14_sat, date(2026, 12, 11))
    r = await client.get("/reports/documents", params={"kind": "report", "ref_date": ref.isoformat()},
                         headers=admin_headers)
    assert r.json()["week_start"] == r14_sat.isoformat()
    st = (await client.get("/reports/documents/status",
                           params={"kind": "report", "ref_date": ref.isoformat()},
                           headers=admin_headers)).json()
    assert st["org_wide"]["status"] == "draft"


async def test_compile_writes_the_r14_window(client, admin_headers, org):
    r = await client.post("/reports/documents/compile",
                          json={"kind": "report", "ref_date": "2026-12-09"}, headers=admin_headers)
    assert r.status_code == 200, r.text
    assert r.json()["week_start"] == "2026-12-05" and r.json()["week_end"] == "2026-12-11"
    r = await client.post("/reports/documents/compile",
                          json={"kind": "plan", "ref_date": "2026-12-09"}, headers=admin_headers)
    assert r.json()["week_start"] == "2026-12-12" and r.json()["week_end"] == "2026-12-18"
