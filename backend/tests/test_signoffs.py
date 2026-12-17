"""Three-step sign-off of a department's weekly report and the issues register
— Phase 4 / decision D4 (docs/CONSOLIDATION-WORKBOOKS-2026-12.md).

QC's lines, from the workbooks: prepared by the QC Manager, reviewed by QA,
approved by the QP. Each signer re-enters their password; one person signs one
line; the order is fixed; signing "prepared" submits and locks the report;
reopening needs a reason and supersedes the signatures without deleting them."""
from tests.conftest import create_user, login_and_set_password

PW = "NewPassword123456"          # login_and_set_password's default new password


async def _person(client, admin_headers, role, department_id=None):
    user, otp = await create_user(client, admin_headers, role=role, full_name=f"{role} Person",
                                  department_id=department_id)
    token = await login_and_set_password(client, user["username"], otp)
    return {"Authorization": f"Bearer {token}"}, user


async def _setup(client, admin_headers):
    await client.post("/workbook/departments/sync", headers=admin_headers)
    await client.post("/registers/sections/sync", headers=admin_headers)
    depts = {d["code"]: d["department_id"] for d in
             (await client.get("/workbook/departments", headers=admin_headers)).json()}
    people = {
        "qc": await _person(client, admin_headers, "QC_MGR", depts["qc"]),
        "qa": await _person(client, admin_headers, "QA_MGR", depts["quality_assurance"]),
        "qp": await _person(client, admin_headers, "QP"),
        "cu": await _person(client, admin_headers, "CU_MGR", depts["cultivation"]),
    }
    return depts, people


async def _qc_report(client, headers, dept_id, ref="2026-12-16"):
    r = await client.post("/reports/documents/compile",
                          json={"kind": "report", "ref_date": ref, "department_id": dept_id}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _sign(step, password=PW):
    return {"step": step, "password": password}


async def test_three_lines_in_order_by_the_right_people(client, admin_headers, org):
    depts, p = await _setup(client, admin_headers)
    qc_h, qa_h, qp_h, cu_h = p["qc"][0], p["qa"][0], p["qp"][0], p["cu"][0]
    doc = await _qc_report(client, qc_h, depts["qc"])

    st = (await client.get(f"/reports/documents/{doc}/signoff", headers=qc_h)).json()
    assert st["applies"] is True and st["next_step"] == "prepared"
    assert [ln["workbook_role"] for ln in st["lines"]] == ["QC Manager", "QA", "QP"]
    assert [ln["can_sign"] for ln in st["lines"]] == [True, False, False]

    # wrong password: nothing signed
    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("prepared", "wrong-password"), headers=qc_h)
    assert r.status_code == 401
    # the line after next cannot jump the queue
    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("approved"), headers=qp_h)
    assert r.status_code == 409 and "prepared" in r.json()["detail"]
    # another department's manager cannot prepare QC's report
    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("prepared"), headers=cu_h)
    assert r.status_code == 403
    # the system administrator never signs
    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("prepared", "TestPassword123456"),
                          headers=admin_headers)
    assert r.status_code == 403
    # the old single lock is refused for a department report that signs in three steps
    r = await client.post(f"/reports/documents/{doc}/lock", headers=qc_h)
    assert r.status_code == 409 and "prepared" in r.json()["detail"]

    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("prepared"), headers=qc_h)
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "locked"
    assert r.json()["signoff"]["signer_name"] == "QC_MGR Person"
    assert "I prepared this report" in r.json()["signoff"]["statement"]

    # four-eyes: the preparer cannot review, even if the role allowed it
    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("reviewed"), headers=qc_h)
    assert r.status_code == 403
    # QA is scoped to its own department but reviews every department's report
    st = (await client.get(f"/reports/documents/{doc}/signoff", headers=qa_h)).json()
    assert st["next_step"] == "reviewed" and st["lines"][1]["can_sign"] is True
    inbox = (await client.get("/reports/documents/signoffs/inbox", headers=qa_h)).json()
    assert [(i["document_id"], i["step"]) for i in inbox] == [(doc, "reviewed")]
    assert (await client.get(f"/reports/documents/{doc}/export.html", headers=qa_h)).status_code == 200
    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("reviewed"), headers=qa_h)
    assert r.status_code == 201, r.text
    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("reviewed"), headers=qa_h)
    assert r.status_code == 409                                        # already signed

    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("approved"), headers=qp_h)
    assert r.status_code == 201, r.text
    st = (await client.get(f"/reports/documents/{doc}/signoff", headers=qp_h)).json()
    assert st["next_step"] is None
    assert [ln["signoff"]["signer_role"] for ln in st["lines"]] == ["QC_MGR", "QA_MGR", "QP"]
    assert [e["action"] for e in st["events"]] == ["signed", "signed", "signed"]

    # the cultivation manager has no business with QC's report
    assert (await client.get(f"/reports/documents/{doc}/signoff", headers=cu_h)).status_code == 403


async def test_signatures_cannot_be_rewritten_by_the_app_role(client, admin_headers, org):
    """document_signoffs is append-only for app_user (SELECT + INSERT policies)."""
    from app.db import rls
    depts, p = await _setup(client, admin_headers)
    qc_h, qc_user = p["qc"]
    doc = await _qc_report(client, qc_h, depts["qc"])
    await client.post(f"/reports/documents/{doc}/sign", json=_sign("prepared"), headers=qc_h)
    actor = {"id": qc_user["id"], "org_id": org["org_id"], "role": "QC_MGR", "department_id": depts["qc"]}
    async with rls(actor) as c:
        changed = await c.fetchval("WITH u AS (UPDATE document_signoffs SET signer_name='forged'"
                                   " WHERE document_id=$1 RETURNING 1) SELECT count(*) FROM u", doc)
        gone = await c.fetchval("WITH d AS (DELETE FROM document_signoffs WHERE document_id=$1"
                                " RETURNING 1) SELECT count(*) FROM d", doc)
    assert changed == 0 and gone == 0


async def test_reopen_needs_a_reason_and_supersedes(client, admin_headers, org):
    depts, p = await _setup(client, admin_headers)
    qc_h, qa_h, qp_h = p["qc"][0], p["qa"][0], p["qp"][0]
    doc = await _qc_report(client, qc_h, depts["qc"])
    await client.post(f"/reports/documents/{doc}/sign", json=_sign("prepared"), headers=qc_h)

    r = await client.post(f"/reports/documents/{doc}/reopen", json={"reason": "typo", "password": PW}, headers=qc_h)
    assert r.status_code == 422
    # before approval the preparer may reopen
    r = await client.post(f"/reports/documents/{doc}/reopen",
                          json={"reason": "Wrong week's samples listed", "password": PW}, headers=qc_h)
    assert r.status_code == 200, r.text
    assert r.json() == {"status": "draft", "superseded": 1}
    st = (await client.get(f"/reports/documents/{doc}/signoff", headers=qc_h)).json()
    assert st["status"] == "draft" and st["next_step"] == "prepared"
    assert st["superseded"][0]["superseded_reason"] == "Wrong week's samples listed"
    assert [e["action"] for e in st["events"]] == ["signed", "reopened"]

    # sign all three again; after approval the preparer can no longer reopen, QA can
    for h, step in ((qc_h, "prepared"), (qa_h, "reviewed"), (qp_h, "approved")):
        r = await client.post(f"/reports/documents/{doc}/sign", json=_sign(step), headers=h)
        assert r.status_code == 201, r.text
    r = await client.post(f"/reports/documents/{doc}/reopen",
                          json={"reason": "Correction after approval", "password": PW}, headers=qc_h)
    assert r.status_code == 403
    r = await client.post(f"/reports/documents/{doc}/reopen",
                          json={"reason": "Correction after approval", "password": PW}, headers=qa_h)
    assert r.status_code == 200 and r.json()["superseded"] == 3


async def test_submit_checks_and_locked_registers(client, admin_headers, org):
    depts, p = await _setup(client, admin_headers)
    qc_h = p["qc"][0]
    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"]}, headers=qc_h)).json()
    issues = next(s for s in secs if s["key"] == "issues")
    r = await client.post("/registers/rows", json={"section_id": issues["id"], "period": "2026-W51",
                                                   "data": {"issue": "HPLC column worn",
                                                            "status": "Отворено | Open"}}, headers=qc_h)
    assert r.status_code == 201, r.text
    row = r.json()
    doc = await _qc_report(client, qc_h, depts["qc"])
    st = (await client.get(f"/reports/documents/{doc}/signoff", headers=qc_h)).json()
    assert any("HPLC column worn" in c for c in st["checks"])          # open issue, no date, not pending
    r = await client.post(f"/reports/documents/{doc}/sign", json=_sign("prepared"), headers=qc_h)
    assert r.status_code == 201 and r.json()["checks"]                  # warnings never block
    # the week is now the submitted record: its registers are read-only
    r = await client.patch(f"/registers/rows/{row['id']}", json={"data": {"issue": "changed"}}, headers=qc_h)
    assert r.status_code == 409


async def test_org_wide_and_uncovered_reports_keep_the_single_lock(client, admin_headers, org):
    from app.db import tasks_admin_pool
    r = await client.post("/reports/documents/compile", json={"kind": "report", "ref_date": "2026-12-16"},
                          headers=admin_headers)
    doc = r.json()["id"]
    st = (await client.get(f"/reports/documents/{doc}/signoff", headers=admin_headers)).json()
    assert st["applies"] is False
    assert (await client.post(f"/reports/documents/{doc}/lock", headers=admin_headers)).status_code == 200
    # a department the workbooks do not cover (Security) keeps the lock too
    sec = str(await tasks_admin_pool().fetchval(
        "INSERT INTO departments(org_id, code, name) VALUES ($1,'security','Security') RETURNING id", org["org_id"]))
    r = await client.post("/reports/documents/compile",
                          json={"kind": "report", "ref_date": "2026-12-16", "department_id": sec}, headers=admin_headers)
    assert (await client.post(f"/reports/documents/{r.json()['id']}/lock", headers=admin_headers)).status_code == 200


async def test_issue_numbers_are_given_once_and_carry_over(client, admin_headers, org):
    depts, p = await _setup(client, admin_headers)
    qc_h = p["qc"][0]
    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"]}, headers=qc_h)).json()
    issues = next(s for s in secs if s["key"] == "issues")

    async def add(period, **data):
        r = await client.post("/registers/rows", json={"section_id": issues["id"], "period": period, "data": data},
                              headers=qc_h)
        assert r.status_code == 201, r.text
        return r.json()

    a = await add("2026-W50", issue="Column", status="Отворено | Open", due="2026-12-20")
    b = await add("2026-W50", issue="Balance", status="Затворено | Closed")
    assert (a["data"]["no"], b["data"]["no"]) == ("И-1", "И-2")

    r = await client.post(f"/registers/{depts['qc']}/2026-W51/carry", headers=qc_h)
    assert r.status_code == 200, r.text
    assert r.json() == {"period": "2026-W51", "from": "2026-W50", "carried": {"issues": 1}}
    again = (await client.post(f"/registers/{depts['qc']}/2026-W51/carry", headers=qc_h)).json()
    assert again["carried"] == {}                                        # nothing twice
    week = (await client.get(f"/registers/{depts['qc']}/2026-W51", headers=qc_h)).json()
    carried = next(s for s in week["sections"] if s["key"] == "issues")["rows"]
    assert [(x["data"]["no"], x["data"]["carried_from"], x["row_ref"]) for x in carried] == \
        [("И-1", "2026-W50", a["row_ref"])]
    # a carried row can be edited like any other
    r = await client.patch(f"/registers/rows/{carried[0]['id']}",
                           json={"data": {**carried[0]["data"], "status": "Затворено | Closed"}}, headers=qc_h)
    assert r.status_code == 200, r.text
    # numbering continues across weeks: never reused
    c = await add("2026-W51", issue="Fridge alarm", status="Отворено | Open")
    assert c["data"]["no"] == "И-3"


async def test_reopen_after_review_is_not_the_preparers_alone(client, admin_headers, org):
    depts, p = await _setup(client, admin_headers)
    qc_h, qa_h = p["qc"][0], p["qa"][0]
    doc = await _qc_report(client, qc_h, depts["qc"])
    await client.post(f"/reports/documents/{doc}/sign", json=_sign("prepared"), headers=qc_h)
    await client.post(f"/reports/documents/{doc}/sign", json=_sign("reviewed"), headers=qa_h)
    r = await client.post(f"/reports/documents/{doc}/reopen",
                          json={"reason": "I want to change it after review", "password": PW}, headers=qc_h)
    assert r.status_code == 403                    # the review stands on it


async def test_issue_number_cannot_be_typed_or_changed(client, admin_headers, org):
    depts, p = await _setup(client, admin_headers)
    qc_h = p["qc"][0]
    secs = (await client.get("/registers/sections", params={"department_id": depts["qc"]}, headers=qc_h)).json()
    issues = next(s for s in secs if s["key"] == "issues")
    r = await client.post("/registers/rows", json={"section_id": issues["id"], "period": "2026-W49",
                                                   "data": {"issue": "x", "no": "И-99"}}, headers=qc_h)
    assert r.json()["data"]["no"] == "И-1"
    r = await client.patch(f"/registers/rows/{r.json()['id']}", json={"data": {"issue": "y", "no": "И-7"}},
                           headers=qc_h)
    assert r.status_code == 200 and r.json()["data"]["no"] == "И-1"


def test_procurement_lines_follow_owner_decision_d6():
    """D6 (17.12.2026): the Procurement manager signs "Procurement Officer";
    the CEO or the COO signs "Finance"; the CEO line stays CEO (or OWNER).
    A Procurement manager of another department, and anyone else, cannot."""
    from app.api.registers import catalogue
    from app.signoff import lines_for, may_sign

    lines = lines_for(catalogue()["departments"]["procurement"]["sign"])
    assert [(x["workbook_role"], x["roles"]) for x in lines] == [
        ("Procurement Officer", ["PC_MGR"]), ("Finance", ["CEO", "COO"]), ("CEO", ["CEO", "OWNER"])]
    officer, finance, ceo = lines
    assert may_sign({"role": "PC_MGR", "department_id": "p"}, officer, "procurement", "p")[0]
    assert not may_sign({"role": "PC_MGR", "department_id": "x"}, officer, "procurement", "p")[0]
    assert not may_sign({"role": "COO", "department_id": None}, officer, "procurement", "p")[0]
    assert may_sign({"role": "COO", "department_id": None}, finance, "procurement", "p")[0]
    assert may_sign({"role": "CEO", "department_id": None}, finance, "procurement", "p")[0]
    assert not may_sign({"role": "OWNER", "department_id": None}, finance, "procurement", "p")[0]
    assert not may_sign({"role": "PC_MGR", "department_id": "p"}, finance, "procurement", "p")[0]
    assert not may_sign({"role": "ADMIN", "department_id": None}, ceo, "procurement", "p")[0]


def test_pc_mgr_is_a_department_scoped_manager():
    from app.roles import CREATABLE_ROLES, DEPT_SCOPED_ROLES, ELEVATED_ROLES
    assert "PC_MGR" in DEPT_SCOPED_ROLES and "PC_MGR" in ELEVATED_ROLES and "PC_MGR" in CREATABLE_ROLES
