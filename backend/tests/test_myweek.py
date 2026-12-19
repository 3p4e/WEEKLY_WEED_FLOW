"""GET /me/week (app.api.myweek — Stage 3 of docs/IMPROVEMENT-PLAN-2026-12.md):
one answer for "what is mine this week" — my overdue / blocked / due-today
tasks, the reports waiting for my signature, and my department's report of
the week as steps with who signed and what is next."""
from datetime import timedelta

from app.worktime import facility_today
from tests.conftest import create_user, login_and_set_password

PW = "NewPassword123456"


async def _person(client, admin_headers, role, department_id=None):
    user, otp = await create_user(client, admin_headers, role=role, full_name=f"{role} Person",
                                  department_id=department_id)
    token = await login_and_set_password(client, user["username"], otp)
    return {"Authorization": f"Bearer {token}"}, user


async def test_my_week_for_a_manager_a_signer_and_an_operator(client, admin_headers, org):
    h = admin_headers
    await client.post("/workbook/departments/sync", headers=h)
    await client.post("/registers/sections/sync", headers=h)
    depts = {d["code"]: d["department_id"] for d in (await client.get("/workbook/departments", headers=h)).json()}
    qc_h, _ = await _person(client, h, "QC_MGR", depts["qc"])
    qa_h, _ = await _person(client, h, "QA_MGR", depts["quality_assurance"])
    op_h, _ = await _person(client, h, "USER", depts["qc"])
    today = facility_today()

    # nothing yet: the manager sees the week with no report, the operator sees only tasks
    wk = (await client.get("/me/week", headers=qc_h)).json()
    assert wk["today"] == today.isoformat() and wk["tasks"] == {"overdue": 0, "blocked": 0, "due_today": 0}
    assert wk["report"]["status"] == "none" and wk["report"]["rows"] == 0 and wk["signatures"] == []
    assert [x["label"].split("(")[-1] for x in wk["report"]["steps"]] == [
        "QC Manager)", "QA)", "QP)"]                                  # the lines to come
    op = (await client.get("/me/week", headers=op_h)).json()
    assert op["report"] is None and op["signatures"] == []

    # the manager's own tasks: one overdue, one due today and blocked
    for title, due, status in (("Late", today - timedelta(days=3), "ongoing"), ("Now", today, "stuck")):
        r = await client.post("/tasks", json={"title": title, "due_date": due.isoformat(), "status": status,
                                              "blocker_reason": "waiting" if status == "stuck" else None,
                                              "department_id": depts["qc"]}, headers=qc_h)
        assert r.status_code == 201, r.text
    assert (await client.get("/me/week", headers=qc_h)).json()["tasks"] == {
        "overdue": 1, "blocked": 1, "due_today": 1}
    assert (await client.get("/me/week", headers=op_h)).json()["tasks"]["overdue"] == 0   # not the operator's

    # the report of the week: compiled, then signed "prepared" → QA is next and has it in the inbox
    r = await client.post("/reports/documents/compile", json={
        "kind": "report", "ref_date": today.isoformat(), "department_id": depts["qc"]}, headers=qc_h)
    assert r.status_code == 200, r.text
    doc = r.json()["id"]
    rep = (await client.get("/me/week", headers=qc_h)).json()["report"]
    assert rep["document_id"] == doc and rep["status"] == "draft" and rep["next"] == "prepared" and rep["mine"]
    assert [s["signed_by"] for s in rep["steps"]] == [None, None, None]
    r = await client.post(f"/reports/documents/{doc}/sign", json={"step": "prepared", "password": PW}, headers=qc_h)
    assert r.status_code == 201, r.text
    rep = (await client.get("/me/week", headers=qc_h)).json()["report"]
    assert rep["status"] == "locked" and rep["next"] == "reviewed" and rep["mine"] is False
    assert rep["steps"][0]["signed_by"] == "QC_MGR Person"
    qa = (await client.get("/me/week", headers=qa_h)).json()
    assert [s["document_id"] for s in qa["signatures"]] == [doc] and qa["signatures"][0]["step"] == "reviewed"
    assert qa["report"]["status"] == "none"          # QA's own department has not started

    # an executive sees the week across the departments; a manager does not get that block
    ceo_h, _ = await _person(client, h, "CEO")
    ex = (await client.get("/me/week", headers=ceo_h)).json()["executive"]
    assert ex["departments"] == 9 and ex["submitted"] == 1 and ex["approved"] == 0 and ex["undecided"] == 0
    assert len(ex["not_submitted"]) == 8 and "Quality Control" not in [d["name"] for d in ex["not_submitted"]]
    assert (await client.get("/me/week", headers=qc_h)).json()["executive"] is None
    # an open issue of a department is a request waiting for a decision
    secs = (await client.get("/registers/sections", params={"department_id": depts["logistics"],
                                                            "mode": "weekly"}, headers=h)).json()
    issues = next(s for s in secs if s["key"] == "issues")
    week = (await client.get("/me/week", headers=qc_h)).json()["report"]["period"]
    r = await client.post("/registers/rows", json={"section_id": issues["id"], "period": week,
                                                   "data": {"issue": "Cold room door seal"}}, headers=h)
    assert r.status_code == 201, r.text
    assert (await client.get("/me/week", headers=ceo_h)).json()["executive"]["undecided"] == 1

    # reopening tells the person who had signed (the reopener is QA here; the preparer is told)
    r = await client.post(f"/reports/documents/{doc}/reopen",
                          json={"reason": "Two test results were entered on the wrong batch", "password": PW},
                          headers=qa_h)
    assert r.status_code == 200, r.text
    inbox = (await client.get("/notifications", headers=qc_h)).json()
    items = inbox["items"] if isinstance(inbox, dict) else inbox
    mine = [n for n in items if (n.get("event") or n).get("verb") == "report_reopened"]
    assert len(mine) == 1, items
    ev = mine[0].get("event") or mine[0]
    assert ev["params"]["reason"].startswith("Two test results") and ev["params"]["department"] == "qc"
    assert (await client.get("/me/week", headers=qc_h)).json()["report"]["status"] == "draft"

    assert (await client.get("/me/week")).status_code == 401


async def test_late_reports_the_panel_and_one_notification_per_week(client, admin_headers, org, monkeypatch):
    """Friday 14:00 passes without a submitted report: the panel says so, the
    manager is told once, the executive sees who is late; submitting clears it."""
    from datetime import datetime, time

    from app import reportscan
    from app.api import myweek
    from app.api.weekwindow import report_window
    from app.worktime import TZ

    h = admin_headers
    await client.post("/workbook/departments/sync", headers=h)
    await client.post("/registers/sections/sync", headers=h)
    depts = {d["code"]: d["department_id"] for d in (await client.get("/workbook/departments", headers=h)).json()}
    qc_h, _ = await _person(client, h, "QC_MGR", depts["qc"])
    wh_h, _ = await _person(client, h, "WH_MGR", depts["logistics"])
    ceo_h, _ = await _person(client, h, "CEO")
    admin = {"id": org["admin_id"], "org_id": org["org_id"], "role": "ADMIN"}
    sat, fri = report_window(facility_today())
    before = datetime.combine(fri, time(13, 59), tzinfo=TZ)
    after = datetime.combine(fri, time(14, 0), tzinfo=TZ)
    assert reportscan.due_week(before) == sat - timedelta(days=7) and reportscan.due_week(after) == sat

    # QC compiles and submits this week's report; Warehouse does not
    r = await client.post("/reports/documents/compile", json={
        "kind": "report", "ref_date": facility_today().isoformat(), "department_id": depts["qc"]}, headers=qc_h)
    doc = r.json()["id"]
    r = await client.post(f"/reports/documents/{doc}/sign", json={"step": "prepared", "password": PW}, headers=qc_h)
    assert r.status_code == 201, r.text

    # before the deadline nobody is late this week (last week was never reported: that shows instead)
    monkeypatch.setattr(myweek, "_now", lambda: before)
    wh = (await client.get("/me/week", headers=wh_h)).json()["report"]
    assert wh["late"] is False and wh["last_week"]["status"] == "none"
    # from Friday 14:00 the unsubmitted week is late; the submitted one is not
    monkeypatch.setattr(myweek, "_now", lambda: after)
    assert (await client.get("/me/week", headers=wh_h)).json()["report"]["late"] is True
    qc = (await client.get("/me/week", headers=qc_h)).json()["report"]
    assert qc["late"] is False and qc["last_week"] is None
    ex = (await client.get("/me/week", headers=ceo_h)).json()["executive"]
    late = [d["name"] for d in ex["late"]]
    assert ex["late_is_this_week"] is True and len(late) == 8 and "Quality Control" not in late
    assert "Warehouse and Logistics" in late

    # the scan tells each late department's manager once; a second run tells nobody
    assert await reportscan.run_for_org(admin, after) == 8
    assert await reportscan.run_for_org(admin, after) == 0
    def late_items(body):
        items = body["items"] if isinstance(body, dict) else body
        return [n for n in items if (n.get("event") or n).get("verb") == "report_late"]
    mine = late_items((await client.get("/notifications", headers=wh_h)).json())
    assert len(mine) == 1 and (mine[0].get("event") or mine[0])["params"]["week_start"] == sat.isoformat()
    assert late_items((await client.get("/notifications", headers=qc_h)).json()) == []    # QC submitted
