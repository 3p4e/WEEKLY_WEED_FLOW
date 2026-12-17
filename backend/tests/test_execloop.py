"""The executive loop — Phase 6 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

Requests come from the departments' own data (weekly issues; lines of the
year documents' decision / recommendation sections); executives decide them
and give directives; every decision and directive lands in the department's
plan ("Management directions"), where the department answers. The
workbook-era `pp-exec-directives/1` file is produced for departments still on
their workbook and accepted from the workbook-era executive page."""
from tests.conftest import create_user, login_and_set_password
from tests.test_workbook_import import _weekly


async def _setup(client, admin_headers):
    await client.post("/workbook/departments/sync", headers=admin_headers)
    await client.post("/registers/sections/sync", headers=admin_headers)
    depts = {d["code"]: d["department_id"] for d in
             (await client.get("/workbook/departments", headers=admin_headers)).json()}
    async def person(role, dept=None):
        u, otp = await create_user(client, admin_headers, role=role, department_id=dept)
        return {"Authorization": f"Bearer {await login_and_set_password(client, u['username'], otp)}"}
    return depts, await person("CEO"), await person("QC_MGR", depts["qc"]), await person("CU_MGR", depts["cultivation"])


async def _qc_requests(client, admin_headers, depts):
    wk = _weekly(tasks=[])
    wk["issues"] = [{"no": "И-1", "id": "pp-wb:qc:i1", "text": "HPLC column worn", "impact": "delays",
                     "action": "approve a new column", "owner": "QC Manager", "due": None, "pending": True,
                     "resolved": False, "status": "Отворено | Open"}]
    r = await client.post("/workbook/import", json=wk, headers=admin_headers)
    assert r.status_code == 200, r.text
    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"], "mode": "annual"},
                             headers=admin_headers)).json()
    dec = next(s for s in secs if s["key"] == "decisions")
    r = await client.post("/registers/rows", json={"section_id": dec["id"], "period": "2026",
                                                   "data": {"text": "Second HPLC system\n- Extra analyst post"}},
                          headers=admin_headers)
    assert r.status_code == 201, r.text


async def test_requests_come_from_the_departments_data(client, admin_headers, org):
    depts, ceo, qc, cu = await _setup(client, admin_headers)
    await _qc_requests(client, admin_headers, depts)
    body = (await client.get("/executive/requests", params={"year": "2026"}, headers=ceo)).json()
    texts = {r["text"]: r for r in body["requests"]}
    assert "И-1 HPLC column worn — approve a new column" in texts
    assert {"Second HPLC system", "Extra analyst post"} <= set(texts)     # one request per line
    assert texts["Second HPLC system"]["source"] == "annual.decisions"
    assert body["counts"] == {"requests": 3, "undecided": 3}
    # a department sees its own requests only
    assert (await client.get("/executive/requests", params={"year": "2026"}, headers=cu)).json()["requests"] == []
    assert len((await client.get("/executive/requests", params={"year": "2026"}, headers=qc)).json()["requests"]) == 3


async def test_a_decision_lands_in_the_departments_plan(client, admin_headers, org):
    depts, ceo, qc, _ = await _setup(client, admin_headers)
    await _qc_requests(client, admin_headers, depts)
    reqs = (await client.get("/executive/requests", params={"year": "2026"}, headers=ceo)).json()["requests"]
    issue = next(r for r in reqs if r["source"] == "issue")

    body = {"request_key": issue["request_key"], "year": 2026, "decision": "approved", "note": "Order in January"}
    assert (await client.put("/executive/decisions", json=body, headers=qc)).status_code == 403   # executives decide
    r = await client.put("/executive/decisions", json=body, headers=ceo)
    assert r.status_code == 200, r.text
    assert r.json()["directions"] == 1
    assert (await client.put("/executive/decisions", json={**body, "request_key": "i:qc:iss:nope"},
                             headers=ceo)).status_code == 404

    plan = (await client.get(f"/registers/{depts['qc']}/2026", params={"mode": "plan"}, headers=qc)).json()
    dirs = next(s for s in plan["sections"] if s["key"] == "directions")["rows"]
    assert len(dirs) == 1 and dirs[0]["row_ref"] == f"dec:{issue['request_key']}"
    assert "Approved — Order in January" in dirs[0]["data"]["dir"] and "Одобрено" in dirs[0]["data"]["dir"]
    assert dirs[0]["data"]["state"] == "Примена | Received"

    # the department answers; a changed decision keeps the answer
    r = await client.patch(f"/registers/rows/{dirs[0]['id']}",
                           json={"data": {**dirs[0]["data"], "answer": "Ordered on 05.01.2027",
                                          "state": "Одговорена | Answered"}}, headers=qc)
    assert r.status_code == 200, r.text
    await client.put("/executive/decisions", json={**body, "decision": "deferred", "note": "After the audit"},
                     headers=ceo)
    plan = (await client.get(f"/registers/{depts['qc']}/2026", params={"mode": "plan"}, headers=qc)).json()
    row = next(s for s in plan["sections"] if s["key"] == "directions")["rows"][0]
    assert "Deferred — After the audit" in row["data"]["dir"]
    assert row["data"]["answer"] == "Ordered on 05.01.2027" and row["data"]["state"] == "Одговорена | Answered"
    reqs = (await client.get("/executive/requests", params={"year": "2026"}, headers=ceo)).json()
    assert reqs["counts"]["undecided"] == 2 and reqs["requests"][-1]["decision"]["decision"] == "deferred"

    # the executive sees the department's answer
    ans = (await client.get("/executive/directions", params={"year": "2026"}, headers=ceo)).json()
    assert [(a["department"], a["answer"]) for a in ans] == [("qc", "Ordered on 05.01.2027")]


async def test_directives_reach_one_or_all_departments(client, admin_headers, org):
    from app.worktime import facility_today
    y = str(facility_today().year)
    depts, ceo, qc, cu = await _setup(client, admin_headers)
    r = await client.post("/executive/directives", json={"title": "Close every open CAPA", "priority": "high",
                                                          "department_id": depts["qc"], "due_date": f"{y}-12-31"},
                          headers=ceo)
    assert r.status_code == 201, r.text
    d_one = r.json()
    r = await client.post("/executive/directives", json={"title": "Budget proposals by 20.12"}, headers=ceo)
    assert r.status_code == 201
    assert (await client.post("/executive/directives", json={"title": "x"}, headers=qc)).status_code == 403

    def dirs(plan):
        return {x["data"]["dir"].split(" (")[0] for x in next(s for s in plan["sections"] if s["key"] == "directions")["rows"]}
    qc_plan = (await client.get(f"/registers/{depts['qc']}/{y}", params={"mode": "plan"}, headers=qc)).json()
    cu_plan = (await client.get(f"/registers/{depts['cultivation']}/{y}", params={"mode": "plan"}, headers=cu)).json()
    assert dirs(qc_plan) == {"Close every open CAPA", "Budget proposals by 20.12"}
    assert dirs(cu_plan) == {"Budget proposals by 20.12"}
    # a department lists the directives that concern it
    assert {d["title"] for d in (await client.get("/executive/directives", headers=cu)).json()} == {"Budget proposals by 20.12"}

    r = await client.patch(f"/executive/directives/{d_one['id']}", json={"status": "completed"}, headers=ceo)
    assert r.status_code == 200 and r.json()["status"] == "completed"
    qc_plan = (await client.get(f"/registers/{depts['qc']}/{y}", params={"mode": "plan"}, headers=qc)).json()
    capa = next(x for x in next(s for s in qc_plan["sections"] if s["key"] == "directions")["rows"]
                if x["data"]["dir"].startswith("Close every open CAPA"))
    assert "Completed" in capa["data"]["dir"] and capa["data"]["due"] == f"{y}-12-31"


async def test_directives_file_both_ways(client, admin_headers, org):
    depts, ceo, qc, _ = await _setup(client, admin_headers)
    await _qc_requests(client, admin_headers, depts)
    reqs = (await client.get("/executive/requests", params={"year": "2026"}, headers=ceo)).json()["requests"]
    await client.put("/executive/decisions", json={"request_key": reqs[0]["request_key"], "year": 2026,
                                                   "decision": "more_info"}, headers=ceo)
    await client.post("/executive/directives", json={"title": "Validate the new method", "department_id": depts["qc"]},
                      headers=ceo)
    f = (await client.get(f"/executive/directives-file/{depts['qc']}", params={"year": "2026"}, headers=ceo)).json()
    assert f["format"] == "pp-exec-directives/1" and f["department"] == {"code": "qc"}
    assert [d["text"] for d in f["directives"]] == ["Validate the new method"]
    # "more information needed" travels as deferred with its own label, as the workbook expects
    assert f["decisions"][0]["decision"] == "deferred" and "More information" in f["decisions"][0]["decision_label"]

    # a file from the workbook-era executive page
    old = {"format": "pp-exec-directives/1", "source": "pp-executive/1", "generated": "2026-12-10T09:00:00Z",
           "department": {"code": "qc"}, "week": "2026-W50",
           "directives": [{"id": "t1", "text": "Prepare for the inspection", "due": "2027-01-31",
                           "priority": "Висок | High", "status": "Отворено | Open"}],
           "decisions": [{"id": "i:qc:iss:old1", "request": "New balance", "decision": "approved",
                          "decision_label": "Одобрено | Approved", "note": "", "date": "2026-12-09"}]}
    r = await client.post("/executive/directives-file", json=old, headers=qc)
    assert r.status_code == 200 and r.json() == {"department": "qc", "year": 2026, "rows": 2}
    r = await client.post("/executive/directives-file", json={**old, "department": {"code": "cultivation"}}, headers=qc)
    assert r.status_code == 403                                           # not their department
    assert (await client.post("/executive/directives-file", json={"format": "x"}, headers=qc)).status_code == 422
