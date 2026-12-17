"""The nine Purely Plant departments as the department workbooks define them
(CoA_TRACK docs/departments/workbook/build_workbooks.py, `D[...]`), mapped onto
WWF department codes — decision D1 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

D1: WWF keeps its own codes (they are stable keys on every task row) and adds
the two departments it lacked, `qp` and `procurement`. The workbook code is
an alias resolved here; the display names follow the workbooks.

Kept dependency-free so the migration that back-fills the two new departments
and the API that serves the catalogue read one list.
"""

# (workbook code, WWF code, English name, Macedonian name)
WORKBOOK_DEPARTMENTS = (
    ("qc",          "qc",                "Quality Control",              "Контрола на квалитет"),
    ("qa",          "quality_assurance", "Quality Assurance",            "Обезбедување на квалитет"),
    ("qp",          "qp",                "Qualified Person (QP)",        "Квалификувано лице (QP)"),
    ("cultivation", "cultivation",       "Cultivation",                  "Одгледување"),
    ("production",  "production",        "Production",                   "Производство"),
    ("fertigation", "irrigation",        "Fertigation",                  "Фертигација"),
    ("warehouse",   "logistics",         "Warehouse and Logistics",      "Магацин и логистика"),
    ("procurement", "procurement",       "Procurement",                  "Набавки"),
    ("maintenance", "tooling",           "Maintenance and Engineering",  "Одржување и инженеринг"),
)

# Departments WWF did not have before D1 (back-filled by migration 0073).
ADDED_BY_D1 = ("qp", "procurement")

# workbook code OR WWF code -> WWF code
DEPT_ALIASES = {**{wb: wwf for wb, wwf, _en, _mk in WORKBOOK_DEPARTMENTS},
                **{wwf: wwf for _wb, wwf, _en, _mk in WORKBOOK_DEPARTMENTS}}
