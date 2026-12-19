"""Register sections that mirror a system record (app.api.linked — Stage 2 of
docs/IMPROVEMENT-PLAN-2026-12.md): a harvest, an IPM application and an OOS
investigation recorded in their own modules appear in the week's register by a
refresh, once; the mirrored rows cannot be edited or deleted in the register,
hand-typed rows stay, a corrected record follows, and a locked week refuses."""
from datetime import timedelta

from app.api.registers import week_key
from app.db import tasks_admin_pool
from app.worktime import facility_today


def _week_of(day) -> str:
    """The register week whose R14 window (Saturday → Friday) holds `day`."""
    return week_key(day + timedelta(days=2))


async def _setup(client, h):
    await client.post("/workbook/departments/sync", headers=h)
    await client.post("/registers/sections/sync", headers=h)
    return {d["code"]: d["department_id"] for d in
            (await client.get("/workbook/departments", headers=h)).json()}


async def _section(client, h, dept, week, key):
    body = (await client.get(f"/registers/{dept}/{week}", headers=h)).json()
    return body, next(s for s in body["sections"] if s["key"] == key)


async def test_harvest_and_ipm_come_from_cultivation(client, admin_headers, org):
    h = admin_headers
    depts = await _setup(client, h)
    cu = depts["cultivation"]
    today = facility_today()
    week = _week_of(today)

    room = (await client.post("/facility/rooms", json={"code": "c180", "name": "Flowering 1.1",
                                                        "kind": "flower"}, headers=h)).json()
    cv = (await client.post("/cultivation/cultivars", json={"code": "ALP", "name": "Alpha"}, headers=h)).json()
    batch = (await client.post("/cultivation/batches", json={
        "room_id": room["id"], "cultivar_id": cv["id"], "code": "ALP122601", "plant_count": 40,
        "phase": "flower"}, headers=h)).json()
    assert "id" in batch, batch
    r = await client.post("/cultivation/harvests", json={
        "batch_id": batch["id"], "lot_code": "LOT-LINK-1", "plants_harvested": 38,
        "wet_weight_g": 12500}, headers=h)
    assert r.status_code == 201, r.text
    r = await client.post("/cultivation/ipm", json={
        "product": "Neem oil", "category": "botanical", "room_id": room["id"], "method": "spray",
        "dose": "5 ml/L", "target": "Spider mite", "phi_days": 7,
        "applied_at": today.isoformat() + "T10:00:00+00:00"}, headers=h)
    assert r.status_code == 201, r.text

    body, sec = await _section(client, h, cu, week, "harvest")
    assert set(body["links"]) == {"harvest", "ipm"} and sec["rows"] == []
    # a row typed by hand before the department moved to the module
    typed = await client.post("/registers/rows", json={"section_id": sec["id"], "period": week,
                                                       "data": {"strain": "Typed", "plants": "3"}}, headers=h)
    assert typed.status_code == 201, typed.text

    r = await client.post(f"/registers/{cu}/{week}/fill/system", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["sections"] == {"harvest": {"rows": 1, "added": 1, "updated": 0, "removed": 0},
                                    "ipm": {"rows": 1, "added": 1, "updated": 0, "removed": 0}}
    _, sec = await _section(client, h, cu, week, "harvest")
    assert len(sec["rows"]) == 2
    mine = next(x for x in sec["rows"] if x["source"] == "system")
    assert mine["data"] == {"strain": "Alpha", "crop": "ALP122601", "date": today.isoformat(),
                            "room": "Цветање 1.1 (C180) | Flowering 1.1 (C180)",
                            "plants": "38", "wet": "12.5"}
    _, ipm = await _section(client, h, cu, week, "ipm")
    assert ipm["rows"][0]["data"]["treat"] == "Neem oil" and ipm["rows"][0]["data"]["phi"] == "7"
    assert ipm["rows"][0]["data"]["dose"] == "5 ml/L · spray"

    # the mirrored row is the module's: not edited, not deleted here
    assert (await client.patch(f"/registers/rows/{mine['id']}", json={"data": {"plants": "1"}},
                               headers=h)).status_code == 409
    assert (await client.delete(f"/registers/rows/{mine['id']}", headers=h)).status_code == 409

    # a second refresh changes nothing; a corrected record follows; the typed row stays
    again = (await client.post(f"/registers/{cu}/{week}/fill/system/harvest", headers=h)).json()
    assert again["sections"]["harvest"] == {"rows": 1, "added": 0, "updated": 0, "removed": 0}
    async with tasks_admin_pool().acquire() as c:
        await c.execute("UPDATE harvests SET plants_harvested=37 WHERE lot_code='LOT-LINK-1'")
    again = (await client.post(f"/registers/{cu}/{week}/fill/system/harvest", headers=h)).json()
    assert again["sections"]["harvest"]["updated"] == 1
    _, sec = await _section(client, h, cu, week, "harvest")
    assert sorted(x["data"]["plants"] for x in sec["rows"]) == ["3", "37"]
    assert next(x for x in sec["rows"] if x["source"] == "system")["id"] == mine["id"]

    # a record that leaves the week takes its mirrored row with it
    async with tasks_admin_pool().acquire() as c:
        await c.execute("UPDATE harvests SET harvested_on = harvested_on - 21 WHERE lot_code='LOT-LINK-1'")
    gone = (await client.post(f"/registers/{cu}/{week}/fill/system/harvest", headers=h)).json()
    assert gone["sections"]["harvest"]["removed"] == 1
    _, sec = await _section(client, h, cu, week, "harvest")
    assert [x["data"]["strain"] for x in sec["rows"]] == ["Typed"]

    assert (await client.post(f"/registers/{cu}/{week}/fill/system/plants", headers=h)).status_code == 404


async def test_open_oos_shows_every_week_until_closed(client, admin_headers, org):
    h = admin_headers
    depts = await _setup(client, h)
    qc = depts["qc"]
    today = facility_today()
    week, nxt, before = _week_of(today), _week_of(today + timedelta(days=7)), _week_of(today - timedelta(days=7))
    r = await client.post("/qc/oos", json={"batch_id": "P050099", "test_name": "Potency (HPLC)",
                                           "specification_value": "18–22 %", "obtained_value": "16.4 %",
                                           "detection_date": today.isoformat()}, headers=h)
    assert r.status_code == 201, r.text
    number = r.json()["oos_number"]

    for w, n in ((before, 0), (week, 1), (nxt, 1)):        # still open next week, unknown the week before
        out = (await client.post(f"/registers/{qc}/{w}/fill/system/dev", headers=h)).json()
        assert out["sections"]["dev"]["rows"] == n, (w, out)
    _, dev = await _section(client, h, qc, week, "dev")
    d = dev["rows"][0]["data"]
    assert d["no"] == number and d["batch"] == "P050099" and d["status"] == "Отворено | Open"
    assert d["kind"].startswith("OOS") and d["desc"] == "Potency (HPLC): 16.4 % (spec 18–22 %)"

    # the carry leaves mirrored rows to the refresh
    carried = (await client.post(f"/registers/{qc}/{_week_of(today + timedelta(days=14))}/carry",
                                 headers=h)).json()
    assert not carried["carried"].get("dev")
