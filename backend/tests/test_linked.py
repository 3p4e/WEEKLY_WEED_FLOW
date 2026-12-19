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
    assert set(body["links"]) == {"harvest", "ipm", "plants"} and sec["rows"] == []
    assert body["links"]["ipm"]["fields"] == ["room", "pest", "obs", "treat", "dose", "phi", "date"]
    # a row typed by hand before the department moved to the module
    typed = await client.post("/registers/rows", json={"section_id": sec["id"], "period": week,
                                                       "data": {"strain": "Typed", "plants": "3"}}, headers=h)
    assert typed.status_code == 201, typed.text

    r = await client.post(f"/registers/{cu}/{week}/fill/system", headers=h)
    assert r.status_code == 200, r.text
    got = r.json()["sections"]
    assert got["harvest"] == got["ipm"] == {"rows": 1, "added": 1, "updated": 0, "removed": 0}
    assert got["plants"]["rows"] >= 1          # the batch's creation is a plant movement
    _, sec = await _section(client, h, cu, week, "harvest")
    assert len(sec["rows"]) == 2
    mine = next(x for x in sec["rows"] if x["source"] == "system")
    assert mine["data"] == {"strain": "Alpha", "crop": "ALP122601", "date": today.isoformat(),
                            "room": "Цветање 1.1 (C180) | Flowering 1.1 (C180)",
                            "plants": "38", "wet": "12.5"}
    _, ipm = await _section(client, h, cu, week, "ipm")
    assert ipm["rows"][0]["data"]["treat"] == "Neem oil" and ipm["rows"][0]["data"]["phi"] == "7"
    assert ipm["rows"][0]["data"]["dose"] == "5 ml/L · spray"

    # the record's fields are the module's: a change to them is not taken, the row is not deleted here
    kept = await client.patch(f"/registers/rows/{mine['id']}", json={"data": {**mine["data"], "plants": "1"}},
                              headers=h)
    assert kept.status_code == 200 and kept.json()["data"]["plants"] == "38"
    assert kept.json()["source"] == "system"
    assert (await client.delete(f"/registers/rows/{mine['id']}", headers=h)).status_code == 409

    # the product lot is not recorded by the module: the department fills it, and a refresh keeps it
    spray = ipm["rows"][0]
    assert "lot" not in spray["data"]
    lot = await client.patch(f"/registers/rows/{spray['id']}",
                             json={"data": {**spray["data"], "lot": "NEEM-L77", "treat": "changed"}}, headers=h)
    assert lot.status_code == 200, lot.text
    assert lot.json()["data"]["lot"] == "NEEM-L77" and lot.json()["data"]["treat"] == "Neem oil"
    await client.post(f"/registers/{cu}/{week}/fill/system/ipm", headers=h)
    _, ipm = await _section(client, h, cu, week, "ipm")
    assert ipm["rows"][0]["data"]["lot"] == "NEEM-L77" and ipm["rows"][0]["source"] == "system"

    # the batch's creation shows as a plant movement; the drying of its lot shows in Production
    _, plants = await _section(client, h, cu, week, "plants")
    made = next(x["data"] for x in plants["rows"] if x["data"]["crop"] == "ALP122601")
    assert made["stage"] == "Цветање | Flowering" and made["count"] == "40" and made["lost"] == ""
    pr = depts["production"]
    out = (await client.post(f"/registers/{pr}/{week}/fill/system", headers=h)).json()
    assert out["sections"]["dry"]["rows"] == 1
    _, dry = await _section(client, h, pr, week, "dry")
    assert dry["rows"][0]["data"] == {"batch": "LOT-LINK-1", "strain": "Alpha", "start": today.isoformat(),
                                      "end": "", "wet": "12.5", "dryw": ""}

    # Fertigation: what was applied and measured; the targets stay the department's
    fe = depts["irrigation"]
    r = await client.post("/cultivation/irrigation", json={
        "room_id": room["id"], "applied_on": today.isoformat(), "method": "drip", "water_volume_l": 120,
        "feed_ec": 2.1, "feed_ph": 5.8, "runoff_ec": 2.6, "runoff_ph": 6.1, "nutrients": "Bloom A+B"},
        headers=h)
    assert r.status_code == 201, r.text
    out = (await client.post(f"/registers/{fe}/{week}/fill/system/ecph", headers=h)).json()
    assert out["sections"]["ecph"]["added"] == 1
    _, ecph = await _section(client, h, fe, week, "ecph")
    assert ecph["rows"][0]["data"] == {"date": today.isoformat(), "room": "Flowering 1.1",
                                       "prog": "Bloom A+B · drip", "eca": "2.1", "pha": "5.8", "vol": "120",
                                       "eco": "2.6", "pho": "6.1"}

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

    assert (await client.post(f"/registers/{cu}/{week}/fill/system/env", headers=h)).status_code == 404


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


async def test_qc_results_and_approved_certificates_come_from_the_lims(client, admin_headers, org):
    h = admin_headers
    depts = await _setup(client, h)
    qc = depts["qc"]
    today = facility_today()
    week = _week_of(today)
    spec = (await client.post("/qc/specifications", json={
        "material_code": "LINK-MAT", "material_name_en": "Cannabis flos",
        "material_name_mk": "Канабис цвет", "version": 1}, headers=h)).json()
    par = (await client.post(f"/qc/specifications/{spec['id']}/parameters", json={
        "test_name_en": "Total THC", "test_name_mk": "Вкупен ТХЦ", "test_method": "HPLC", "unit": "%",
        "lower_limit": 18.0, "upper_limit": 30.0}, headers=h)).json()
    coa = (await client.post("/qc/certificates", json={"batch_id": "P050123", "specification_id": spec["id"]},
                             headers=h)).json()
    r = await client.post(f"/qc/certificates/{coa['id']}/results", json={
        "parameter_id": par["id"], "test_name": "Total THC", "result_numeric": 21.4, "unit": "%",
        "result_date": today.isoformat(), "source_institution": "Farmahem",
        "source_document_code": "FH-2026-881"}, headers=h)
    assert r.status_code == 201, r.text

    out = (await client.post(f"/registers/{qc}/{week}/fill/system/tests", headers=h)).json()
    assert out["sections"]["tests"] == {"rows": 1, "added": 1, "updated": 0, "removed": 0}
    _, tests = await _section(client, h, qc, week, "tests")
    row = tests["rows"][0]
    assert row["data"] == {"batch": "P050123", "sample": "", "sdate": "", "test": "Total THC",
                           "lab": "Farmahem", "method": "HPLC", "report": "FH-2026-881", "limit": "18–30",
                           "result": "21.4", "unit": "%", "rdate": today.isoformat(),
                           "verdict": "Одговара | Complies"}
    # the strain is not on the result: QC fills it, and the verdict stays the certificate's
    put = await client.patch(f"/registers/rows/{row['id']}", json={"data": {
        **row["data"], "strain": "Alpha", "verdict": "Не одговара | Does not comply"}}, headers=h)
    assert put.status_code == 200, put.text
    assert put.json()["data"]["strain"] == "Alpha" and put.json()["data"]["verdict"] == "Одговара | Complies"

    # a voided certificate's results leave the register
    async with tasks_admin_pool().acquire() as c:
        await c.execute("UPDATE qc_certificates SET status='VOIDED', void_reason='test', voided_at=now(),"
                        " voided_by=$2 WHERE id=$1", coa["id"], org["admin_id"])
        # an approved Certificate of Quality, written as the LIMS leaves it
        await c.execute(
            "INSERT INTO qc_coq(org_id, coq_number, batch_id, specification_id, status, overall_conform,"
            " compiled_by, compiled_at, reviewed_by, reviewed_at)"
            " VALUES ($1,'CoQ-PP-LINK-1','P050123',$2,'APPROVED',true,$3,now(),$3,now()),"
            "        ($1,'CoQ-PP-LINK-2','P050124',$2,'DRAFT',NULL,$3,now(),NULL,NULL)",
            org["org_id"], spec["id"], org["admin_id"])
    out = (await client.post(f"/registers/{qc}/{week}/fill/system", headers=h)).json()["sections"]
    assert out["tests"]["removed"] == 1 and out["coq"] == {"rows": 1, "added": 1, "updated": 0, "removed": 0}
    _, coq = await _section(client, h, qc, week, "coq")
    assert coq["rows"][0]["data"] == {"no": "CoQ-PP-LINK-1", "batch": "P050123", "date": today.isoformat()}
