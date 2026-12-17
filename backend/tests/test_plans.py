"""Cultivation and drying plan calculators (app.api.plans; the calculations
are the workbook's own, ported to app.plans and checked against the
workbook's JavaScript — see docs/CONSOLIDATION-WORKBOOKS-2026-12.md).

Cultivation builds its annual plan from its rules, rooms and strains;
Production loads those harvests from the database by the cultivation batch
key and builds its drying and processing plan; a rebuild keeps keys, row ids
and numbers, hand-edited and started batches stay, and the hidden plan
fields survive an ordinary row edit."""
from tests.conftest import create_user, login_and_set_password

Y = "2027"


async def _setup(client, admin_headers):
    await client.post("/workbook/departments/sync", headers=admin_headers)
    await client.post("/registers/sections/sync", headers=admin_headers)
    depts = {d["code"]: d["department_id"] for d in
             (await client.get("/workbook/departments", headers=admin_headers)).json()}
    return depts


async def _secs(client, h, dept, mode):
    return {s["key"]: s["id"] for s in (await client.get(
        "/registers/sections", params={"department_id": dept, "mode": mode}, headers=h)).json()}


async def _rows(client, h, dept, mode, key):
    body = (await client.get(f"/registers/{dept}/{Y}", params={"mode": mode}, headers=h)).json()
    return next(s for s in body["sections"] if s["key"] == key)["rows"]


async def _patch(client, h, row, **data):
    r = await client.patch(f"/registers/rows/{row['id']}", json={"data": {**row["data"], **data}}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


async def _cultivation_plan(client, h, cu):
    s = await _secs(client, h, cu, "cplan")
    r = await client.post(f"/registers/{cu}/{Y}/fill/rooms", headers=h)
    assert r.status_code == 200 and r.json()["rows"] == 11, r.text
    for room in await _rows(client, h, cu, "cplan", "c_rooms"):
        kind = room["data"]["kind"]
        cap = {"Клон": "2000", "Вег": "1000", "Цвет": "100"}.get(kind[:4])
        if cap:
            await _patch(client, h, room, cap=cap, **({"strain": "Alpha"} if kind.startswith("Цвет") else {}))
    rules = (await _rows(client, h, cu, "cplan", "c_rules"))[0]
    await _patch(client, h, rules, start="2027-01-04", clean_f="3", spare="10", avoid_we="Да | Yes")
    r = await client.post("/registers/rows", json={"section_id": s["c_strains"], "period": Y, "data": {
        "strain": "Alpha", "clone": "14", "veg": "21", "flower": "63", "succ": "85", "yield": "45"}}, headers=h)
    assert r.status_code == 201, r.text
    return s


async def test_cultivation_builds_and_rebuilds_the_same_slots(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    cu, h = depts["cultivation"], admin_headers
    # nothing entered yet: the plan says what is missing
    miss = (await client.post(f"/registers/{cu}/{Y}/fill/cplan", headers=h)).json()["miss"]
    assert any("flowering" in m for m in miss)

    await _cultivation_plan(client, h, cu)
    r = await client.post(f"/registers/{cu}/{Y}/fill/cplan", headers=h)
    assert r.status_code == 200, r.text
    first = r.json()
    assert first["added"] > 10 and first["year"] == 2027
    rows = await _rows(client, h, cu, "cplan", "c_batches")
    b = rows[0]["data"]
    assert b["key"].startswith("2027-C1") and b["gen"] and b["no"] == "1"
    assert b["harvest"] > b["flower"] > b["veg"] > b["cut"]
    assert {(x["data"]["harvest"]) for x in rows} and all(
        __import__("datetime").date.fromisoformat(x["data"]["harvest"]).weekday() < 5 for x in rows)

    # a rebuild gives the same slots the same keys, row ids and numbers
    again = (await client.post(f"/registers/{cu}/{Y}/fill/cplan", headers=h)).json()
    rows2 = await _rows(client, h, cu, "cplan", "c_batches")
    assert again["added"] == first["added"]
    assert [(x["id"], x["data"]["key"], x["data"]["no"]) for x in rows2] == \
        [(x["id"], x["data"]["key"], x["data"]["no"]) for x in rows]

    # a batch changed by hand stays as it is; the hidden fields survive the edit
    edited = await _patch(client, h, rows2[0], plants="80")
    assert edited["data"]["key"] == rows2[0]["data"]["key"] and edited["data"]["gen"] == rows2[0]["data"]["gen"]
    third = (await client.post(f"/registers/{cu}/{Y}/fill/cplan", headers=h)).json()
    assert third["fixed"] == 1 and third["added"] == first["added"] - 1
    kept = next(x for x in await _rows(client, h, cu, "cplan", "c_batches") if x["id"] == rows2[0]["id"])
    assert kept["data"]["plants"] == "80"

    calc = (await client.get(f"/registers/{cu}/{Y}/calculated", headers=h)).json()["plan"]
    assert calc["kind"] == "cultivation"
    assert len(calc["gantt"]["weeks"]) == 52 and calc["gantt"]["rows"]
    assert calc["month"][-1]["m"] == "total" and calc["month"][-1]["harvests"] > 10
    assert any("рачно" in c["todo"] for c in calc["check"])            # the hand-edited batch is listed
    assert calc["year"][0]["v"] == "2027"

    week = (await client.get(f"/registers/{cu}/2027-W02/plan-week", headers=h)).json()
    assert isinstance(week, list)


async def test_production_follows_cultivation_by_the_batch_key(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    cu, pr, h = depts["cultivation"], depts["production"], admin_headers
    await _cultivation_plan(client, h, cu)
    assert (await client.post(f"/registers/{cu}/{Y}/fill/cplan", headers=h)).status_code == 200
    cult = await _rows(client, h, cu, "cplan", "c_batches")
    in_year = [x for x in cult if x["data"]["harvest"].startswith(Y)]

    s = await _secs(client, h, pr, "dplan")
    r = await client.post(f"/registers/{pr}/{Y}/fill/drooms", headers=h)
    assert r.status_code == 200 and r.json()["rows"] >= 6, r.text
    for room in await _rows(client, h, pr, "dplan", "d_rooms"):
        k = room["data"]["kind"]
        if k.startswith("Сушење"):
            await _patch(client, h, room, cap="400")
        elif k.startswith("Завршно"):
            await _patch(client, h, room, cap="200")
    rules = (await _rows(client, h, pr, "dplan", "d_rules"))[0]
    await _patch(client, h, rules, dry_days="10", clean_d="2", cure_days="14", trim_days="3", pack_days="2")

    r = await client.post(f"/registers/{pr}/{Y}/fill/dimport", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["loaded"] == len(in_year)
    harvests = await _rows(client, h, pr, "dplan", "d_harvest")
    assert {x["data"]["cref"] for x in harvests} == {x["data"]["key"] for x in in_year}

    r = await client.post(f"/registers/{pr}/{Y}/fill/dplan", headers=h)
    assert r.status_code == 200 and r.json()["added"] == len(in_year), r.text
    batches = await _rows(client, h, pr, "dplan", "d_batches")
    first = min(batches, key=lambda x: x["data"]["harvest"])
    d = first["data"]
    assert d["dry_in"] == d["harvest"] and d["dry_out"] < d["trim_in"] < d["pack_in"] < d["pack_out"]

    # Cultivation moves a harvest: the planned drying batch follows on the next load
    src = next(x for x in cult if x["data"]["key"] == d["cref"])
    await _patch(client, h, src, harvest="2027-03-10")
    r = (await client.post(f"/registers/{pr}/{Y}/fill/dimport", headers=h)).json()
    assert r["redone"] == 1 and any(c["k"] == "harvest" and c["applied"] for c in r["changes"])
    moved = next(x for x in await _rows(client, h, pr, "dplan", "d_batches") if x["data"]["cref"] == d["cref"])
    assert moved["data"]["harvest"] == "2027-03-10" and moved["id"] == first["id"]

    calc = (await client.get(f"/registers/{pr}/{Y}/calculated", headers=h)).json()["plan"]
    assert calc["kind"] == "production" and calc["gantt"]["rows"] and calc["month"][-1]["harvests"] == len(in_year)
    assert s["d_batches"]


async def test_a_department_without_the_plan_and_scope(client, admin_headers, org):
    depts = await _setup(client, admin_headers)
    assert (await client.post(f"/registers/{depts['qc']}/{Y}/fill/cplan", headers=admin_headers)).status_code == 409
    assert (await client.post(f"/registers/{depts['qc']}/{Y}/fill/rooms", headers=admin_headers)).status_code == 409
    assert (await client.get(f"/registers/{depts['qc']}/{Y}/calculated", headers=admin_headers)).json()["plan"] is None
    u, otp = await create_user(client, admin_headers, role="QC_MGR", department_id=depts["qc"])
    qc = {"Authorization": f"Bearer {await login_and_set_password(client, u['username'], otp)}"}
    assert (await client.post(f"/registers/{depts['cultivation']}/{Y}/fill/cplan", headers=qc)).status_code == 404


async def test_this_weeks_steps_become_tasks(client, admin_headers, org):
    """The workbook's "Add this week's steps as tasks": a step is a task once;
    a pending task follows the plan when the date moves; a started one keeps
    its own dates and is counted as left. A plan's first cuttings fall in the
    year before it, and are found there."""
    from datetime import date as _d

    from tests.conftest import tasks_admin_pool
    depts = await _setup(client, admin_headers)
    cu, h = depts["cultivation"], admin_headers
    await _cultivation_plan(client, h, cu)
    assert (await client.post(f"/registers/{cu}/{Y}/fill/cplan", headers=h)).status_code == 200
    first = min((x for x in await _rows(client, h, cu, "cplan", "c_batches")), key=lambda x: x["data"]["cut"])
    cut = _d.fromisoformat(first["data"]["cut"])
    assert cut.year == 2026                                  # the 2027 plan starts cutting in 2026
    iy, iw, _ = cut.isocalendar()
    week = f"{iy}-W{iw:02d}"

    steps = (await client.get(f"/registers/{cu}/{week}/plan-week", headers=h)).json()
    assert any(s["pk"] == f"cp:{first['data']['key']}:cut" for s in steps)
    r = (await client.post(f"/registers/{cu}/{week}/fill/week-steps", headers=h)).json()
    assert r["steps"] == len(steps) and r["created"] == len(steps) and r["left"] == 0
    again = (await client.post(f"/registers/{cu}/{week}/fill/week-steps", headers=h)).json()
    assert again["created"] == 0 and again["updated"] == 0 and again["unchanged"] == len(steps)

    ref = f"pp-plan:cultivation:cp:{first['data']['key']}:cut"
    t = await tasks_admin_pool().fetchrow("SELECT * FROM tasks WHERE org_id=$1 AND external_ref=$2", org["org_id"], ref)
    assert t["status"] == "pending" and t["week_start"] == cut and "plan-2027" in t["tags"] and t["department"] == "cultivation"

    # the plan moves the cutting by a day: the pending task follows
    from datetime import timedelta as _td
    moved = cut + _td(days=1 if cut.weekday() < 6 else -1)        # still in the same week
    await _patch(client, h, first, cut=moved.isoformat())
    r = (await client.post(f"/registers/{cu}/{week}/fill/week-steps", headers=h)).json()
    assert r["updated"] == 1
    t = await tasks_admin_pool().fetchrow("SELECT * FROM tasks WHERE id=$1", t["id"])
    assert t["week_start"] == moved

    # once the task is under way it keeps its own date
    await tasks_admin_pool().execute("UPDATE tasks SET status='ongoing' WHERE id=$1", t["id"])
    first = next(x for x in await _rows(client, h, cu, "cplan", "c_batches") if x["id"] == first["id"])
    await _patch(client, h, first, cut=cut.isoformat())
    r = (await client.post(f"/registers/{cu}/{week}/fill/week-steps", headers=h)).json()
    assert r["left"] == 1 and r["updated"] == 0
    assert (await tasks_admin_pool().fetchrow("SELECT week_start FROM tasks WHERE id=$1", t["id"]))["week_start"] == moved

    assert (await client.post(f"/registers/{depts['qc']}/{week}/fill/week-steps", headers=h)).status_code == 409


async def test_week_steps_refuse_a_locked_week(client, admin_headers, org, monkeypatch):
    import app.api.plans as plans

    async def locked(c, dept_id, period):
        return True
    depts = await _setup(client, admin_headers)
    monkeypatch.setattr(plans, "week_locked", locked)
    r = await client.post(f"/registers/{depts['cultivation']}/2027-W02/fill/week-steps", headers=admin_headers)
    assert r.status_code == 409 and "locked" in r.text
