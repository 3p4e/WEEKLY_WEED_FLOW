"""Regenerate app/data/workbook_sections.json from the built department workbooks.

    python backend/scripts/import_workbook_catalogue.py <dir with PP_*_Workbook.html>

The department workbooks (CoA_TRACK docs/departments/workbook/) embed their
whole configuration as `const CFG = {...};` in each built HTML file. That CFG
is what the departments actually run, so it is the source here rather than
build_workbooks.py (whose output depends on assets and post-processing).

Kept: every section of every mode (weekly, annual, ops, plan, cplan, dplan),
with its fields, options, help text, numbering, sums and row rules, plus the
department's code, names, task types, areas, owners (roles), extra task
attributes, sign roles, rooms and daily-process definitions. Dropped: AI
provider/relay settings (WWF keeps AI server-side), embedded images, and the
QC time-record tables (historical data, not configuration).

Phase 3 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.
"""
import glob
import json
import os
import re
import sys

from_dir = sys.argv[1] if len(sys.argv) > 1 else "."
OUT = os.path.join(os.path.dirname(__file__), "..", "app", "data", "workbook_sections.json")

MODES = ("weekly", "annual", "ops", "plan", "cplan", "dplan")
KEEP = ("code", "name", "scope", "accent", "attrs", "sign", "eur", "vat", "themes",
        "templates", "rooms", "cdaily", "cplan_rooms", "tools", "holidays")


def build_of(html: str) -> str:
    m = re.search(r'PP_BUILD\s*=\s*"([^"]+)"', html)
    return m.group(1) if m else ""


def main() -> None:
    files = sorted(glob.glob(os.path.join(from_dir, "PP_*_Workbook.html")))
    if not files:
        raise SystemExit(f"no PP_*_Workbook.html in {from_dir}")
    out = {"source": "CoA_TRACK docs/departments/workbook", "departments": {}}
    for p in files:
        html = open(p, encoding="utf-8").read()
        i = html.index("const CFG = ") + len("const CFG = ")
        cfg, _ = json.JSONDecoder().raw_decode(html[i:])
        dept = {k: cfg[k] for k in KEEP if k in cfg}
        dept["build"] = build_of(html)
        for m in MODES:
            if cfg.get(m):
                dept[m] = cfg[m]
        out["departments"][cfg["code"]] = dept
    builds = sorted({d["build"] for d in out["departments"].values()})
    out["build"] = builds[-1] if builds else ""
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    print(f"{OUT}: {len(out['departments'])} departments, build {out['build']}")


if __name__ == "__main__":
    main()
