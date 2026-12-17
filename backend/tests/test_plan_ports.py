"""The plan calculators in app.plans are ports of the department workbooks'
own JavaScript (CoA_TRACK docs/departments/workbook/src/cultivation_plan.js and
production_plan.js). tests/fixtures/plans holds scenarios together with what
the workbook's JavaScript returned for them (run in node with the workbook's
own helpers): every build, gantt, month table, check and week list of the
port must be the same. Two differences are by design and normalised here:
the port writes a batch label "Бр. N | No. N" in both languages where the
workbook shows one, and a load from Cultivation carries no file time."""
import copy
import json
import re
from datetime import date
from pathlib import Path

import pytest

from app.plans import cultivation_plan as cp
from app.plans import drying_plan as dp

FIX = Path(__file__).parent / "fixtures" / "plans"


def _norm(o):
    if isinstance(o, dict):
        return {k: _norm(v) for k, v in o.items() if not k.startswith("_")}
    if isinstance(o, list):
        return [_norm(x) for x in o]
    if isinstance(o, float) and o == int(o):
        return int(o)
    if isinstance(o, str):
        o = re.sub(r"Бр\. (\S+) \| No\. \1", r"Бр. \1", o)
        return re.sub(r"(Вчитување на|Load of) \d\d\.\d\d\.\d{4} \d\d:\d\d:", r"\1:", o).replace("Вчитување на:", "Вчитување:").replace("Load of:", "Load:")
    return o


def _monday(week: str) -> str:
    y, w = week.split("-W")
    return date.fromisocalendar(int(y), int(w), 1).isoformat()


def _run_cp(S):
    c = S["DB"]["cplan"]
    y1, rules = int(S["Y"]) + 1, c["c_rules"][0]
    r = cp.build(rules, c["c_rooms"], c["c_strains"], copy.deepcopy(c["c_batches"]), y1)
    out = {"build": {"miss": r["miss"]} if r.get("miss") else
           {"added": r["added"], "kept": r["kept"], "fixed": r["fixed"], "stagger": r["stagger"], "rows": r["rows"]}}
    allb = r.get("rows") or c["c_batches"]
    p = cp.prepare(rules, c["c_rooms"], c["c_strains"], allb, y1)
    out.update(gantt=cp.gantt(p), month=cp.month(p), check=cp.check(p, allb, S["today"]), year=cp.year_summary(p),
               week=cp.week_events(p["batches"], p["rooms"], _monday(S["week"])))
    return out


def _run_dp(S):
    c = S["DB"]["dplan"]
    y1, rules = int(S["Y"]) + 1, c["d_rules"][0]
    harvests, batches, changes = c["d_harvest"], copy.deepcopy(c["d_batches"]), []
    out = {}
    if S.get("cult"):
        res = dp.load_from_cultivation(harvests, batches, S["cult"], "Одгледување 01.12.2026 | Cultivation 01.12.2026")
        harvests, batches, changes = res["harvests"], res["batches"], res["changes"]
        if res["redo"]:
            b = dp.build(rules, c["d_rooms"], harvests, batches, y1, only=set(res["redo"]))
            if not b.get("miss"):
                batches = b["rows"]
        out["build"] = {"added": None, "rows": batches}
        out["changes"] = changes
    else:
        r = dp.build(rules, c["d_rooms"], harvests, batches, y1)
        out["build"] = {"miss": r["miss"]} if r.get("miss") else {"added": r["added"], "kept": r["kept"], "rows": r["rows"]}
        batches = r.get("rows", batches)
    out["harvests"] = [{k: v for k, v in h.items() if k != "src"} for h in harvests]
    p = dp.prepare(rules, c["d_rooms"], harvests, batches, y1)
    out.update(gantt=dp.gantt(p), month=dp.month(p), week=dp.week_events(p["batches"], _monday(S["week"])),
               check=dp.check(p, [x for x in changes if x.get("applied")], S["today"]))
    return out


@pytest.mark.parametrize("name", sorted(p.stem for p in FIX.glob("*.json")))
def test_port_equals_the_workbook(name):
    fx = json.loads((FIX / f"{name}.json").read_text(encoding="utf-8"))
    got = _norm((_run_cp if name.startswith("cp") else _run_dp)(fx["scenario"]))
    want = _norm(fx["workbook"])
    for part, value in want.items():
        assert got.get(part) == value, f"{name}: {part} differs from the workbook"
