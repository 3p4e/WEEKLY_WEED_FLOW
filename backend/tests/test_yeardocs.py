"""Year documents — Phase 5 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

An annual workbook file (pp-dept-annual/1) fills the department's year
registers: the annual report, the operational report, the plan / roadmap /
budget. WWF calculates what the workbooks calculate (method, work by type and
month, register status, roadmap by month, budget sums, risk levels), fills the
roadmap and the workload from the year's data, and accepts the plan into next
year's weeks as planned tasks.

The fixture's shapes and numbers were drafted by nvidia/nemotron-3.5-lightning
(NIM delegation, docs/agents/NVIDIA_DELEGATION.md); its garbled mixed-script
text was rewritten by hand."""
from tests.test_workbook_import import _task, _weekly

ANNUAL_PACKS = {
    "annual": {
        "kpi": {"rows": [
            {"id": "r1", "ind": "Серии со сертификат за квалитет | Batches with a certificate of quality",
             "val": "120", "unit": "бр.", "source": "LIMS", "note": "Verified quarterly"},
            {"id": "r2", "ind": "HPLC мерења | HPLC measurements", "val": "450", "unit": "бр.",
             "source": "Lab schedule", "note": "System suitability passed"},
            {"id": "r3", "ind": "Отстапувања (затворени) | Deviations (closed)", "val": "15", "unit": "бр.",
             "source": "QMS", "note": "Closed within 30 days"}]},
        "projects": {"rows": [
            {"id": "p1", "name": "Method validation", "start": "2026-03-01", "end": "2026-05-31",
             "status": "Во тек | In progress", "what": "Validation of the new HPLC methods",
             "result": "Completed in May 2026", "next": "Final report"}]},
        "key": {"rows": [{"id": "k1", "text": "Every released batch carried a certificate of quality"}]},
    },
    "ops": {
        "costs": {"rows": [
            {"id": "c1", "date": "2026-01-15", "item": "HPLC calibration", "amt": "150 000", "source": "Finance", "note": ""},
            {"id": "c2", "date": "2026-03-10", "item": "Reference standards", "amt": "", "source": "", "note": "price pending"},
            {"id": "c3", "date": "2026-05-20", "item": "Pump repair", "amt": "8 500", "source": "Maintenance", "note": ""}]},
    },
    "plan": {
        "roadmap": {"rows": [
            {"id": "m1", "ms": "Finish HPLC method validation", "start": "2027-01-15", "end": "2027-03-15",
             "owner": "Менаџер на КК | QC Manager", "pre": "", "result": "Validated methods", "from": ""},
            {"id": "m2", "ms": "QC SOP review and publication", "start": "2027-04-01", "end": "2027-06-30",
             "owner": "Менаџер на КК | QC Manager", "pre": "", "result": "", "from": ""},
            {"id": "m3", "ms": "Risk-based QC audit", "start": "", "end": "2027-12-31",
             "owner": "QA", "pre": "", "result": "", "from": ""}]},
        "budget": {"rows": [
            {"id": "b1", "cat": "Опрема | Equipment", "item": "Centrifuge", "basis": "CAPEX",
             "amt": "3 200 000", "status": "Понуда | Quote", "source": "Procurement"},
            {"id": "b2", "cat": "Материјали и реагенси | Materials and reagents", "item": "HPLC standards",
             "basis": "Consumption", "amt": "450 000", "status": "Проценка | Estimate", "source": "Lab"},
            {"id": "b3", "cat": "Услуги | Services", "item": "Method validation services", "basis": "Project",
             "amt": "180 000", "status": "Одобрено | Approved", "source": "Finance"}]},
        "risks": {"rows": [
            {"id": "x1", "risk": "HPLC downtime", "lik": "Средна | Medium", "imp": "Висока | High",
             "level": "", "action": "Keep a backup instrument"},
            {"id": "x2", "risk": "Inspection readiness", "lik": "Ниска | Low", "imp": "Средна | Medium",
             "level": "Средна | Medium", "action": "Mock inspection"},
            {"id": "x3", "risk": "Staff shortage", "lik": "Висока | High", "imp": "Висока | High",
             "level": "", "action": "Cross-train"}]},
    },
}


def _annual_file(year=2026, generated="2026-12-17T10:00:00.000Z"):
    return {"format": "pp-dept-annual/1", "source": "pp-workbook/1", "generated": generated,
            "department": {"code": "qc", "mk": "КК", "en": "QC"}, "year": year, "plan_year": year + 1,
            "eur": 61.5, "vat": 18, "calculated": {}, "weeks": [], **ANNUAL_PACKS}


async def _setup(client, admin_headers):
    await client.post("/workbook/departments/sync", headers=admin_headers)
    await client.post("/registers/sections/sync", headers=admin_headers)
    return {d["code"]: d["department_id"] for d in
            (await client.get("/workbook/departments", headers=admin_headers)).json()}


async def test_annual_file_fills_the_year_documents(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    r = await client.post("/workbook/import", json=_annual_file(), headers=admin_headers)
    assert r.status_code == 200, r.text
    assert r.json()["registers"] == {"rows": 3 + 1 + 1 + 3 + 3 + 3 + 3, "unknown_sections": []}

    plan = (await client.get(f"/registers/{depts['qc']}/2026", params={"mode": "plan"}, headers=admin_headers)).json()
    road = next(s for s in plan["sections"] if s["key"] == "roadmap")["rows"]
    assert [x["data"]["ms"] for x in road][:2] == ["Finish HPLC method validation", "QC SOP review and publication"]
    assert road[0]["row_ref"] == "pp-wb:qc:m1" and road[0]["source"] == "workbook"
    annual = (await client.get(f"/registers/{depts['qc']}/2026", params={"mode": "annual"}, headers=admin_headers)).json()
    assert next(s for s in annual["sections"] if s["key"] == "key")["rows"][0]["data"]["text"].startswith("Every")

    # re-import replaces what the file owns; a row typed in WWF stays
    goals = next(s for s in plan["sections"] if s["key"] == "goals")
    await client.post("/registers/rows", json={"section_id": goals["id"], "period": "2026",
                                               "data": {"goal": "Zero repeat deviations"}}, headers=admin_headers)
    newer = _annual_file(generated="2026-12-18T10:00:00.000Z")
    newer["plan"] = {"roadmap": {"rows": [ANNUAL_PACKS["plan"]["roadmap"]["rows"][0]]}}
    r = await client.post("/workbook/import", json=newer, headers=admin_headers)
    assert r.status_code == 200, r.text
    plan = (await client.get(f"/registers/{depts['qc']}/2026", params={"mode": "plan"}, headers=admin_headers)).json()
    by = {s["key"]: s["rows"] for s in plan["sections"]}
    assert len(by["roadmap"]) == 1 and by["goals"][0]["data"]["goal"] == "Zero repeat deviations"


async def test_budget_sums_risk_levels_and_gantt(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    await client.post("/workbook/import", json=_annual_file(), headers=admin_headers)
    calc = (await client.get(f"/registers/{depts['qc']}/2026/calculated", headers=admin_headers)).json()
    assert calc["plan_year"] == 2027
    costs = calc["sums"]["ops.costs"]
    assert costs["total_mkd"] == 158500 and costs["open_lines"] == 1
    assert costs["total_eur"] == round(158500 / 61.5, 2)
    assert costs["total_mkd_incl_vat"] == round(158500 * 1.18, 2)
    assert calc["sums"]["plan.budget"]["total_mkd"] == 3830000
    assert sorted(calc["risks"].values()) == ["Висока | High", "Висока | High"]   # x2 has its own level
    g = {x["milestone"]: x["months"] for x in calc["gantt"]}
    assert g["Finish HPLC method validation"][:4] == ["■", "■", "◆", ""]
    assert g["Risk-based QC audit"][11] == "◆" and "■" not in g["Risk-based QC audit"]   # no start: due only


async def test_work_by_type_month_and_register_status(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    wk = _weekly(tasks=[_task("a", task_type="SOP / документ | SOP / document", status="completed",
                              completed_date="2026-12-16"),
                        _task("b", task_type="Отстапување / OOS | Deviation / OOS", status="stuck",
                              blocker_reason="waiting for a part")])
    wk["report"] = [{"id": "dev", "rows": [{"_id": "pp-wb:qc:d1", "no": "1", "status": "Отворено | Open"},
                                           {"_id": "pp-wb:qc:d2", "no": "2", "status": "Затворено | Closed"}]}]
    r = await client.post("/workbook/import", json=wk, headers=admin_headers)
    assert r.status_code == 200, r.text
    calc = (await client.get(f"/registers/{depts['qc']}/2026/calculated", headers=admin_headers)).json()
    assert calc["method"]["entries"] == 2 and calc["method"]["completed"] == 1
    assert calc["method"]["first_week"] == "2026-W51"
    assert {t["type"]: t["entries"] for t in calc["bytype"]} == {"sop": 1, "capa": 1}
    dec = calc["bymonth"][11]
    assert (dec["entries"], dec["completed"], dec["blocked"]) == (2, 1, 1)
    dev = next(d for d in calc["devsum"] if d["register"] == "dev")
    assert (dev["items"], dev["closed"], dev["open"]) == (2, 1, 1)


async def test_fill_roadmap_and_workload(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    wk = _weekly(tasks=[_task("open1", status="ongoing"), _task("done1", status="completed",
                                                                 completed_date="2026-12-16")])
    wk["issues"] = [{"no": "И-1", "id": "pp-wb:qc:i1", "text": "HPLC column worn", "impact": "", "action": "order",
                     "owner": "QC Manager", "due": None, "pending": True, "resolved": False, "status": "Отворено | Open"}]
    await client.post("/workbook/import", json=wk, headers=admin_headers)

    r = await client.post(f"/registers/{depts['qc']}/2026/fill/unfinished", headers=admin_headers)
    assert r.status_code == 200 and r.json() == {"added": 2}                 # one open task, one open issue
    assert (await client.post(f"/registers/{depts['qc']}/2026/fill/unfinished", headers=admin_headers)).json() == {"added": 0}
    plan = (await client.get(f"/registers/{depts['qc']}/2026", params={"mode": "plan"}, headers=admin_headers)).json()
    road = next(s for s in plan["sections"] if s["key"] == "roadmap")["rows"]
    assert {x["data"]["ms"] for x in road} == {"Task open1", "HPLC column worn"}

    r = await client.post(f"/registers/{depts['qc']}/2026/fill/workload", headers=admin_headers)
    assert r.status_code == 200 and r.json()["rows"] >= 3
    plan = (await client.get(f"/registers/{depts['qc']}/2026", params={"mode": "plan"}, headers=admin_headers)).json()
    wl = {x["row_ref"]: x for x in next(s for s in plan["sections"] if s["key"] == "workload")["rows"]}
    assert wl["fill:wl:tasks"]["data"]["y26"] == "2"
    # the next year's assumption a person typed survives a refill
    await client.patch(f"/registers/rows/{wl['fill:wl:tasks']['id']}",
                       json={"data": {**wl["fill:wl:tasks"]["data"], "y27": "about 150"}}, headers=admin_headers)
    await client.post(f"/registers/{depts['qc']}/2026/fill/workload", headers=admin_headers)
    plan = (await client.get(f"/registers/{depts['qc']}/2026", params={"mode": "plan"}, headers=admin_headers)).json()
    wl = {x["row_ref"]: x for x in next(s for s in plan["sections"] if s["key"] == "workload")["rows"]}
    assert wl["fill:wl:tasks"]["data"]["y27"] == "about 150"


async def test_accept_plan_creates_next_years_tasks_once(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    await client.post("/workbook/import", json=_annual_file(), headers=admin_headers)
    r = await client.post(f"/registers/{depts['qc']}/2026/accept-plan", headers=admin_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["plan_year"] == 2027 and body["created"] == 4             # 2 milestones + 2 due reminders
    assert [s["row_ref"] for s in body["skipped"]] == ["pp-wb:qc:m3"]       # no start date
    again = (await client.post(f"/registers/{depts['qc']}/2026/accept-plan", headers=admin_headers)).json()
    assert again["created"] == 0 and again["updated"] == 4                 # updated, never duplicated
    tasks = (await client.get("/tasks?include_archived=true", headers=admin_headers)).json()
    plan = sorted((t["title"], t["due_date"]) for t in tasks if "plan-2027" in (t.get("tags") or []))
    assert plan == [("Finish HPLC method validation", "2027-03-15"),
                    ("QC SOP review and publication", "2027-06-30"),
                    ("Рок | Due: Finish HPLC method validation", "2027-03-15"),
                    ("Рок | Due: QC SOP review and publication", "2027-06-30")]


async def test_bad_year_is_422(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    assert (await client.get(f"/registers/{depts['qc']}/2026-W51/calculated", headers=admin_headers)).status_code == 422
