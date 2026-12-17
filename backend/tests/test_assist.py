"""The register assistant — Phase 7 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

The assistant proposes row changes, the server checks them against the
workbook's agent rules and keeps the proposal, and only the person who asked
applies the ticked items — with their own edits — and can undo them while
nobody has touched those rows since. The model is reached through the Letta
binding `register_assist`; here a fake stands in for it."""
import json

from tests.conftest import create_user, login_and_set_password, tasks_admin_pool

WEEK = "2026-W51"


def _reply(items, text="Готово | Done"):
    return f"{text}\n<<<ACTIONS>>>\n{json.dumps(items, ensure_ascii=False)}\n<<<END>>>"


async def _setup(client, admin_headers, org, monkeypatch, reply, bind=True):
    await client.post("/workbook/departments/sync", headers=admin_headers)
    await client.post("/registers/sections/sync", headers=admin_headers)
    depts = {d["code"]: d["department_id"] for d in
             (await client.get("/workbook/departments", headers=admin_headers)).json()}
    if bind:
        await tasks_admin_pool().execute(
            "INSERT INTO ai_agent_bindings(org_id, function_key, scope, letta_agent_id, is_active)"
            " VALUES ($1,'register_assist','org','fake-agent',true)", org["org_id"])
    seen = {"reply": reply}

    async def fake(agent_id, text, timeout=30):
        seen["prompt"] = text
        return seen["reply"]
    import app.api.assist as assist
    monkeypatch.setattr(assist, "_letta_message", fake)

    async def person():
        u, otp = await create_user(client, admin_headers, role="QC_MGR", department_id=depts["qc"])
        return {"Authorization": f"Bearer {await login_and_set_password(client, u['username'], otp)}"}
    qc = depts["qc"]
    secs = {s["key"]: s["id"] for s in (await client.get(
        "/registers/sections", params={"department_id": qc}, headers=admin_headers)).json()}
    return qc, await person(), person, secs, seen


async def _ask(client, h, qc, text="please"):
    r = await client.post(f"/registers/{qc}/{WEEK}/assist", params={"mode": "weekly"},
                          json={"request": text}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


async def _issue(client, h, secs, **data):
    r = await client.post("/registers/rows", json={"section_id": secs["issues"], "period": WEEK,
                                                   "data": {"issue": "HPLC column worn", "status": "Отворено | Open",
                                                            **data}}, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


async def _issues(client, h, qc):
    body = (await client.get(f"/registers/{qc}/{WEEK}", params={"mode": "weekly"}, headers=h)).json()
    return next(s for s in body["sections"] if s["key"] == "issues")["rows"]


def _apply(client, h, pid, accept, fields=None):
    return client.post(f"/registers/assist/{pid}/apply", json={"accept": accept, "fields": fields or {}}, headers=h)


async def test_not_configured_without_binding(client, admin_headers, org, monkeypatch):
    qc, h, *_ = await _setup(client, admin_headers, org, monkeypatch, "x", bind=False)
    body = await _ask(client, h, qc)
    assert body == {"available": False, "reason": "not_configured", "function": "register_assist"}


async def test_proposal_is_checked_against_the_agent_rules(client, admin_headers, org, monkeypatch):
    reply = _reply([
        {"op": "add", "place": "issues", "fields": {"issue": "Chamber alarm", "status": "Open",
                                                    "due": "17.12.2026", "no": "И-99"}, "why": "alarm"},
        {"op": "add", "place": "tests", "fields": {"verdict": "Complies"}},   # a decision field only
        {"op": "add", "place": "nope", "fields": {"x": "1"}},
        {"op": "explode"},
    ])
    qc, h, _, _, seen = await _setup(client, admin_headers, org, monkeypatch, reply)
    p = await _ask(client, h, qc)
    assert p["available"] is True and p["status"] == "pending" and p["summary"] == "Готово | Done"
    assert p["actions"] == [{"op": "add", "place": "issues", "why": "alarm", "fields": {
        "issue": "Chamber alarm", "status": "Отворено | Open", "due": "2026-12-17"}}]
    assert [d["index"] for d in p["dropped"]] == [1, 2, 3]
    assert "PLACE issues" in seen["prompt"] and "field verdict" not in seen["prompt"]
    assert "-----BEGIN DATA-----" in seen["prompt"]


async def test_apply_writes_only_the_ticked_items_with_the_persons_edits(client, admin_headers, org, monkeypatch):
    reply = _reply([{"op": "edit", "row": "r1", "fields": {"status": "Closed"}, "why": "fixed"},
                    {"op": "add", "place": "issues", "fields": {"issue": "Chamber alarm"}}])
    qc, h, _, secs, _ = await _setup(client, admin_headers, org, monkeypatch, reply)
    old = await _issue(client, h, secs)
    p = await _ask(client, h, qc)
    assert p["actions"][0]["old"] == {"status": "Отворено | Open"} and p["actions"][0]["row_id"] == old["id"]
    r = await _apply(client, h, p["id"], [1], {"1": {"owner": "QC Manager"}})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "applied"
    rows = {x["id"]: x["data"] for x in await _issues(client, h, qc)}
    assert rows[old["id"]]["status"] == "Отворено | Open"               # item 0 was not ticked
    new = next(d for i, d in rows.items() if i != old["id"])
    assert new["issue"] == "Chamber alarm" and new["owner"] == "QC Manager" and new["no"] == "И-2"
    assert (await _apply(client, h, p["id"], [0])).status_code == 409   # applied once
    # a decision field cannot be slipped in through the person's edits either
    p2 = await _ask(client, h, qc)
    assert (await _apply(client, h, p2["id"], [1], {"1": {"no": "И-7"}})).status_code == 422
    # a field that became a decision field after the proposal is not written
    await tasks_admin_pool().execute(
        "UPDATE department_sections SET definition = jsonb_set(definition, '{fields,0,decision}', 'true')"
        " WHERE id=$1", secs["issues"])
    assert (await _apply(client, h, p2["id"], [1])).status_code == 409


async def test_only_the_asker_confirms(client, admin_headers, org, monkeypatch):
    reply = _reply([{"op": "add", "place": "issues", "fields": {"issue": "x"}}])
    qc, h, person, _, _ = await _setup(client, admin_headers, org, monkeypatch, reply)
    p = await _ask(client, h, qc)
    other = await person()
    assert (await _apply(client, other, p["id"], [0])).status_code == 403
    r = await client.post(f"/registers/assist/{p['id']}/discard", headers=h)
    assert r.json()["status"] == "discarded"
    assert (await _apply(client, h, p["id"], [0])).status_code == 409
    listed = (await client.get(f"/registers/{qc}/{WEEK}/assist", params={"mode": "weekly"}, headers=h)).json()
    assert [x["status"] for x in listed] == ["discarded"]


async def test_a_row_changed_since_the_proposal_is_refused(client, admin_headers, org, monkeypatch):
    reply = _reply([{"op": "edit", "row": "r1", "fields": {"impact": "none"}}])
    qc, h, _, secs, _ = await _setup(client, admin_headers, org, monkeypatch, reply)
    row = await _issue(client, h, secs)
    p = await _ask(client, h, qc)
    r = await client.patch(f"/registers/rows/{row['id']}", json={"data": {**row["data"], "owner": "Ana"}}, headers=h)
    assert r.status_code == 200, r.text
    r = await _apply(client, h, p["id"], [0])
    assert r.status_code == 409 and "changed since" in r.text


async def test_undo_puts_the_rows_back(client, admin_headers, org, monkeypatch):
    reply = _reply([{"op": "edit", "row": "r1", "fields": {"impact": "none"}},
                    {"op": "add", "place": "issues", "fields": {"issue": "Chamber alarm"}}])
    qc, h, _, secs, seen = await _setup(client, admin_headers, org, monkeypatch, reply)
    row = await _issue(client, h, secs)
    before = await _issues(client, h, qc)
    p = await _ask(client, h, qc)
    assert (await _apply(client, h, p["id"], [0, 1])).status_code == 200
    assert len(await _issues(client, h, qc)) == 2
    r = await client.post(f"/registers/assist/{p['id']}/undo", headers=h)
    assert r.status_code == 200 and r.json()["status"] == "undone"
    after = await _issues(client, h, qc)
    assert [(x["id"], x["data"]) for x in after] == [(x["id"], x["data"]) for x in before]

    # a delete comes back with its id; a row changed after applying is not undone
    seen["reply"] = _reply([{"op": "delete", "row": "r1"}])
    p = await _ask(client, h, qc)
    assert (await _apply(client, h, p["id"], [0])).status_code == 200
    assert await _issues(client, h, qc) == []
    assert (await client.post(f"/registers/assist/{p['id']}/undo", headers=h)).status_code == 200
    assert [x["id"] for x in await _issues(client, h, qc)] == [row["id"]]

    seen["reply"] = _reply([{"op": "add", "place": "issues", "fields": {"issue": "y"}}])
    p = await _ask(client, h, qc)
    assert (await _apply(client, h, p["id"], [0])).status_code == 200
    new = next(x for x in await _issues(client, h, qc) if x["id"] != row["id"])
    await client.patch(f"/registers/rows/{new['id']}", json={"data": {**new["data"], "owner": "Ana"}}, headers=h)
    assert (await client.post(f"/registers/assist/{p['id']}/undo", headers=h)).status_code == 409


async def test_a_locked_week_is_not_offered(client, admin_headers, org, monkeypatch):
    import app.api.assist as assist

    async def locked(c, dept_id, period):
        return True
    qc, h, *_ = await _setup(client, admin_headers, org, monkeypatch, "x")
    monkeypatch.setattr(assist, "week_locked", locked)
    r = await client.post(f"/registers/{qc}/{WEEK}/assist", params={"mode": "weekly"},
                          json={"request": "x"}, headers=h)
    assert r.status_code == 409


def test_parse_and_coerce():
    from app.api.assist import coerce_value, normalize_actions, parse_actions
    assert parse_actions('{"summary": "s", "actions": [{"op": "delete", "row": "r1"}]}') == \
        ("s", [{"op": "delete", "row": "r1"}])
    assert parse_actions("just text") == ("just text", [])
    assert parse_actions("t <<<ACTIONS>>> not json <<<END>>>") == ("t", [])
    assert coerce_value({"type": "number"}, "5.0") == "5" and coerce_value({"type": "number"}, "nan") is None
    assert coerce_value({"type": "date"}, "2026-02-30") is None and coerce_value({"type": "days"}, "Mon") is None
    places = {"issues": {"fields": {"issue": {"type": "textarea"}}, "decision": set()}}
    kept, dropped = normalize_actions([{"op": "delete", "row": ["r1"]}, {"op": "add", "place": ["issues"]},
                                       {"op": "edit", "row": "r1", "fields": {"issue": "a"}},
                                       {"op": "delete", "row": "r1"}],
                                      places, {"r1": {"place": "issues", "data": {"issue": "b"}}})
    assert [k["op"] for k in kept] == ["edit"]
    assert [d["reason"] for d in dropped] == ["unknown row", "unknown place", "row already changed by an earlier item"]
