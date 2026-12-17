"""Department registers — Phase 3 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

Sections come from the catalogue generated from the built department
workbooks (app/data/workbook_sections.json); rows are per department and ISO
week. The workbook file fills them on import; rows entered in WWF are
validated against the section's field definitions; a locked week is the
submitted record and cannot change."""
from datetime import date

from tests.conftest import create_user, login_and_set_password
from tests.test_workbook_import import _task, _weekly


async def _setup(client, admin_headers, org):
    r = await client.post("/workbook/departments/sync", headers=admin_headers)
    assert r.status_code == 200, r.text
    r = await client.post("/registers/sections/sync", headers=admin_headers)
    assert r.status_code == 200, r.text
    depts = {d["code"]: d["department_id"] for d in
             (await client.get("/workbook/departments", headers=admin_headers)).json()}
    return depts, r.json()


def test_catalogue_covers_all_nine_workbooks():
    from app.api.registers import catalogue
    from app.workbook_departments import WORKBOOK_DEPARTMENTS
    cat = catalogue()
    assert set(cat["departments"]) == {wb for wb, *_ in WORKBOOK_DEPARTMENTS}
    assert cat["build"]
    qc = {s["id"] for s in cat["departments"]["qc"]["weekly"]}
    assert {"tests", "coq", "dev", "issues", "next", "key"} <= qc
    assert "cplan" in cat["departments"]["cultivation"] and "dplan" in cat["departments"]["production"]
    assert all("providers" not in d and "nimRelay" not in d for d in cat["departments"].values())


async def test_sync_seeds_every_department_and_is_idempotent(client, admin_headers, org):
    depts, first = await _setup(client, admin_headers, org)
    assert set(first["departments"]) == set(depts)
    assert all(v["created"] > 0 for v in first["departments"].values())
    again = (await client.post("/registers/sections/sync", headers=admin_headers)).json()
    assert all(v == {"created": 0, "updated": 0, "deactivated": 0} for v in again["departments"].values())

    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"]},
                             headers=admin_headers)).json()
    keys = [s["key"] for s in secs]
    assert keys.index("key") < keys.index("tests") < keys.index("issues") < keys.index("next")
    assert "tasks" not in keys                      # tasks live in `tasks`
    tests = next(s for s in secs if s["key"] == "tests")
    assert tests["title"] == "Samples and tests" and tests["title_mk"] == "Примероци и испитувања"
    verdict = next(f for f in tests["definition"]["fields"] if f["k"] == "verdict")
    assert verdict["decision"] is True              # a person decides; the AI never writes it
    qp = [s["key"] for s in (await client.get("/registers/sections", params={"department_id": depts["qp"]},
                                              headers=admin_headers)).json()]
    assert "cert" in qp
    annual = (await client.get("/registers/sections", params={"department_id": depts["qc"], "mode": "plan"},
                               headers=admin_headers)).json()
    assert annual, "year-mode sections are seeded too (Phase 5 fills them)"


async def test_rows_are_validated_against_the_definition(client, admin_headers, org):
    depts, _ = await _setup(client, admin_headers, org)
    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"]},
                             headers=admin_headers)).json()
    tests = next(s for s in secs if s["key"] == "tests")
    key = next(s for s in secs if s["key"] == "key")

    def row(**data):
        return {"section_id": tests["id"], "period": "2026-W51", "data": data}

    r = await client.post("/registers/rows", json=row(batch="P160012", sdate="2026-12-14",
                                                     verdict="Одговара | Complies"), headers=admin_headers)
    assert r.status_code == 201, r.text
    created = r.json()
    assert created["source"] == "app" and created["position"] == 0

    for bad, why in ((row(nope="x"), "unknown field"), (row(sdate="14.12.2026"), "date"),
                     (row(sdate="2026-02-30"), "real date"), (row(verdict="Maybe"), "not an option")):
        r = await client.post("/registers/rows", json=bad, headers=admin_headers)
        assert r.status_code == 422 and why in r.json()["detail"], (bad, r.text)
    r = await client.post("/registers/rows", json={**row(batch="x"), "period": "2026-12"}, headers=admin_headers)
    assert r.status_code == 422

    r = await client.post("/registers/rows", json={"section_id": key["id"], "period": "2026-W51",
                                                   "data": {"text": "Released two batches"}},
                          headers=admin_headers)
    assert r.status_code == 201, r.text

    r = await client.patch(f"/registers/rows/{created['id']}", json={"data": {"batch": "P160013"}},
                           headers=admin_headers)
    assert r.status_code == 200 and r.json()["data"] == {"batch": "P160013"}

    week = (await client.get(f"/registers/{depts['qc']}/2026-W51", headers=admin_headers)).json()
    assert week["locked"] is False
    by_key = {s["key"]: s for s in week["sections"]}
    assert [x["data"]["batch"] for x in by_key["tests"]["rows"]] == ["P160013"]
    assert by_key["key"]["rows"][0]["data"]["text"] == "Released two batches"

    r = await client.delete(f"/registers/rows/{created['id']}", headers=admin_headers)
    assert r.status_code == 204


async def test_number_limits(client, admin_headers, org):
    depts, _ = await _setup(client, admin_headers, org)
    for code in depts:
        for mode in ("weekly", "annual", "ops", "plan"):
            secs = (await client.get("/registers/sections", params={"department_id": depts[code], "mode": mode},
                                     headers=admin_headers)).json()
            for s in secs:
                f = next((f for f in s["definition"].get("fields", [])
                          if f.get("type") == "number" and f.get("max") is not None), None)
                if f:
                    period = "2026-W51" if mode == "weekly" else "2026"
                    r = await client.post("/registers/rows", json={"section_id": s["id"], "period": period,
                                                                   "data": {f["k"]: str(f["max"] + 1)}},
                                          headers=admin_headers)
                    assert r.status_code == 422 and "maximum" in r.json()["detail"]
                    r = await client.post("/registers/rows", json={"section_id": s["id"], "period": period,
                                                                   "data": {f["k"]: str(f["max"]).replace(".", ",")}},
                                          headers=admin_headers)
                    assert r.status_code == 201, r.text   # decimal comma is accepted
                    return
    raise AssertionError("no bounded number field in the catalogue")


async def test_locked_week_refuses_changes(client, admin_headers, org):
    from app.db import tasks_admin_pool
    depts, _ = await _setup(client, admin_headers, org)
    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"]},
                             headers=admin_headers)).json()
    key = next(s for s in secs if s["key"] == "key")
    r = await client.post("/registers/rows", json={"section_id": key["id"], "period": "2026-W50",
                                                   "data": {"text": "before lock"}}, headers=admin_headers)
    row_id = r.json()["id"]
    # W50's R14 report window opens Sat 05.12.2026
    await tasks_admin_pool().execute(
        "INSERT INTO weekly_documents(org_id, kind, week_start, week_end, department_id, status)"
        " VALUES ($1,'report',$2,$3,$4,'locked')",
        org["org_id"], date(2026, 12, 5), date(2026, 12, 11), depts["qc"])
    assert (await client.get(f"/registers/{depts['qc']}/2026-W50", headers=admin_headers)).json()["locked"]
    r = await client.post("/registers/rows", json={"section_id": key["id"], "period": "2026-W50",
                                                   "data": {"text": "after lock"}}, headers=admin_headers)
    assert r.status_code == 409
    assert (await client.patch(f"/registers/rows/{row_id}", json={"data": {"text": "x"}},
                               headers=admin_headers)).status_code == 409
    assert (await client.delete(f"/registers/rows/{row_id}", headers=admin_headers)).status_code == 409


async def test_import_fills_registers_and_replaces_only_workbook_rows(client, admin_headers, org):
    depts, _ = await _setup(client, admin_headers, org)
    payload = _weekly(status="submitted")
    payload["report"] = [{"no": "1", "id": "tests", "rows": [
        {"_id": "pp-wb:qc:r1", "batch": "P160012", "test": "Потентност (HPLC) | Potency (HPLC)",
         "verdict": "Одговара | Complies"},
        {"_id": "pp-wb:qc:", "batch": "P160013"}]},
        {"no": "2", "id": "gone_section", "rows": [{"_id": "pp-wb:qc:z", "x": "1"}]}]
    payload["issues"] = [{"no": "И-1", "id": "pp-wb:qc:i1", "text": "HPLC column worn", "impact": "delays",
                          "action": "order column", "owner": "QC Manager", "due": None, "pending": True,
                          "resolved": False, "status": "Отворено | Open"}]
    r = await client.post("/workbook/import", json=payload, headers=admin_headers)
    assert r.status_code == 200, r.text
    regs = r.json()["registers"]
    assert regs["unknown_sections"] == ["gone_section"]
    assert regs["rows"] == 2 + 1 + 1 + 1        # tests rows, highlight, issue, next-week line

    # a row typed in WWF for the same week survives a re-import
    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"]},
                             headers=admin_headers)).json()
    coq = next(s for s in secs if s["key"] == "coq")
    await client.post("/registers/rows", json={"section_id": coq["id"], "period": "2026-W51",
                                               "data": {"no": "CoQ-77"}}, headers=admin_headers)
    payload = _weekly(status="submitted", generated="2026-12-18T09:00:00.000Z")
    payload["report"] = [{"id": "tests", "rows": [{"_id": "pp-wb:qc:r1", "batch": "P160012",
                                                   "verdict": "Одговара | Complies"}]}]
    r = await client.post("/workbook/import", json=payload, headers=admin_headers)
    assert r.status_code == 200, r.text

    week = (await client.get(f"/registers/{depts['qc']}/2026-W51", headers=admin_headers)).json()
    by_key = {s["key"]: s for s in week["sections"]}
    assert [x["row_ref"] for x in by_key["tests"]["rows"]] == ["pp-wb:qc:r1"]   # P160013 dropped with the file
    assert by_key["coq"]["rows"][0]["data"]["no"] == "CoQ-77"
    assert by_key["issues"]["rows"] == []
    assert by_key["next"]["rows"][0]["data"]["task"] == "Plan line"
    assert by_key["next"]["rows"][0]["data"]["prio"] == "Среден | Medium"
    assert by_key["key"]["rows"][0]["data"]["text"] == "One thing went well"


async def test_backfill_replays_the_archive(client, admin_headers, org):
    from app.db import tasks_admin_pool
    depts, _ = await _setup(client, admin_headers, org)
    payload = _weekly()
    payload["report"] = [{"id": "tests", "rows": [{"_id": "pp-wb:qc:b1", "batch": "P1"}]}]
    await client.post("/workbook/import", json=payload, headers=admin_headers)
    # simulate an archive imported before Phase 3: no register rows yet
    await tasks_admin_pool().execute("DELETE FROM register_rows WHERE org_id=$1", org["org_id"])
    r = await client.post("/registers/backfill", headers=admin_headers)
    assert r.status_code == 200 and r.json()["applied"] == 1, r.text
    week = (await client.get(f"/registers/{depts['qc']}/2026-W51", headers=admin_headers)).json()
    assert next(s for s in week["sections"] if s["key"] == "tests")["rows"][0]["data"]["batch"] == "P1"


async def test_compiled_document_carries_registers_instead_of_the_fixed_grid(client, admin_headers, org):
    depts, _ = await _setup(client, admin_headers, org)
    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"]},
                             headers=admin_headers)).json()
    tests = next(s for s in secs if s["key"] == "tests")
    await client.post("/registers/rows", json={"section_id": tests["id"], "period": "2026-W51",
                                               "data": {"batch": "P160099"}}, headers=admin_headers)
    r = await client.post("/reports/documents/compile",
                          json={"kind": "report", "ref_date": "2026-12-16", "department_id": depts["qc"]},
                          headers=admin_headers)
    assert r.status_code == 200, r.text
    content = r.json()["content"]
    assert content["content_version"] == 3
    reg = content["registers"][0]
    assert reg["period"] == "2026-W51" and reg["department"]["code"] == "qc"
    rows = next(s for s in reg["sections"] if s["key"] == "tests")["rows"]
    assert rows[0]["data"]["batch"] == "P160099"
    assert content["template_sections"] == []        # quality_gmp grid replaced by the registers

    html = await client.get(f"/reports/documents/{r.json()['id']}/export.html", headers=admin_headers)
    assert html.status_code == 200 and "P160099" in html.text and "Samples and tests" in html.text


async def test_scoped_manager_sees_only_own_registers(client, admin_headers, org):
    depts, _ = await _setup(client, admin_headers, org)
    user, otp = await create_user(client, admin_headers, role="CU_MGR", department_id=depts["cultivation"])
    headers = {"Authorization": f"Bearer {await login_and_set_password(client, user['username'], otp)}"}
    assert (await client.get(f"/registers/{depts['qc']}/2026-W51", headers=headers)).status_code == 404
    assert (await client.get(f"/registers/{depts['cultivation']}/2026-W51", headers=headers)).status_code == 200
    qc_sec = (await client.get("/registers/sections", params={"department_id": depts["qc"]},
                               headers=admin_headers)).json()[0]
    r = await client.post("/registers/rows", json={"section_id": qc_sec["id"], "period": "2026-W51",
                                                   "data": {}}, headers=headers)
    assert r.status_code == 404
    assert (await client.post("/registers/sections/sync", headers=headers)).status_code == 403


def test_amount_parsing_follows_the_workbook_notation():
    from app.api.registers import _amount
    assert _amount("1 250 000") == 1250000
    assert _amount("1.250.000,50") == 1250000.5
    assert _amount("1250000.5") == 1250000.5
    assert _amount("61,5") == 61.5


async def test_amount_fields_are_checked(client, admin_headers, org):
    depts, _ = await _setup(client, admin_headers, org)
    for mode in ("plan", "annual", "ops"):
        for s in (await client.get("/registers/sections", params={"department_id": depts["qc"], "mode": mode},
                                   headers=admin_headers)).json():
            f = next((f for f in s["definition"].get("fields", []) if f.get("type") == "amount"), None)
            if f:
                r = await client.post("/registers/rows", json={"section_id": s["id"], "period": "2026",
                                                               "data": {f["k"]: "много"}}, headers=admin_headers)
                assert r.status_code == 422 and "amount" in r.json()["detail"]
                r = await client.post("/registers/rows", json={"section_id": s["id"], "period": "2026",
                                                               "data": {f["k"]: "1 250 000,50"}}, headers=admin_headers)
                assert r.status_code == 201, r.text
                return
    raise AssertionError("no amount field in QC's year sections")
