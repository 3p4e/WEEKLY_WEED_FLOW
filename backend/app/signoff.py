"""Three-step sign-off of a department's weekly report — decision D4 of
docs/CONSOLIDATION-WORKBOOKS-2026-12.md (Phase 4).

The department workbooks close a week with three sign-off lines — Prepared,
Reviewed, Approved — each labelled with the role that signs it, and those roles
differ per department (QC is approved by the QP, Warehouse by the Logistics
Manager, Fertigation by QA …; see `sign` in app/data/workbook_sections.json).
In the workbooks they are typed names, "not signatures". In WWF each line is
an authenticated act: the signer re-enters their password, and the line
records who, in which role, when and with what statement.

This module holds the pure rules (no I/O): which WWF roles may sign which line
of which department's report, and in what order. The API is
app/api/signoffs.py.

Rules
- Order: prepared → reviewed → approved. Signing "prepared" is the
  submission: it locks the report (the registers of that week with it).
- Four-eyes: one person signs at most one line of a report.
- Role: the signer holds a WWF role mapped from the line's workbook role.
  When that role is the department's own manager role, the signer must also
  belong to that department (a cultivation manager prepares Cultivation's
  report, not Production's).
- ADMIN (system administrator) never signs.
- Procurement's lines (owner decision D6, 17.12.2026): the Procurement
  manager (PC_MGR) signs "Procurement Officer"; the CEO or the COO signs
  "Finance".
"""
import re


STEPS = ("prepared", "reviewed", "approved")

# The workbook role named in a sign line -> WWF roles that may sign it.
# OWNER may sign a CEO line (the owner ranks above the CEO).
LABEL_ROLES: dict[str, tuple[str, ...]] = {
    "QC Manager": ("QC_MGR",),
    "QA Manager": ("QA_MGR",),
    "QA": ("QA_MGR",),
    "QP": ("QP",),
    "Cultivation Manager": ("CU_MGR",),
    "Production Manager": ("PR_MGR",),
    "Maintenance Manager": ("MU_MGR",),
    "Logistics Manager": ("WH_MGR",),
    "Warehouse Keeper": ("WH_MGR",),          # staff do not open documents yet; the manager prepares
    "Fertigation Technician": ("IR_MGR",),    # likewise
    "CEO": ("CEO", "OWNER"),
    # owner decision D6 (17.12.2026): the Procurement manager signs the
    # Procurement Officer line; the CEO or the COO signs Finance
    "Procurement Officer": ("PC_MGR",),
    "Finance": ("CEO", "COO"),
}

# A department-scoped manager role -> the department it manages.
ROLE_HOME = {
    "CU_MGR": "cultivation", "IR_MGR": "irrigation", "PR_MGR": "production",
    "QC_MGR": "qc", "QA_MGR": "quality_assurance", "WH_MGR": "logistics",
    "MU_MGR": "tooling", "SE_MGR": "security", "PC_MGR": "procurement",
}

_PAREN = re.compile(r"\(([^()]*)\)\s*$")


def label_role(label: str) -> str:
    """'Подготвено од (Менаџер на КК) | Prepared (QC Manager)' -> 'QC Manager'."""
    en = label.split(" | ", 1)[1] if " | " in label else label
    m = _PAREN.search(en.strip())
    return m.group(1).strip() if m else en.strip()


def lines_for(sign_labels: list[str] | None) -> list[dict] | None:
    """The three lines of a department, or None when the workbooks give it no
    sign roles (then the report keeps WWF's single lock)."""
    if not sign_labels or len(sign_labels) != 3:
        return None
    out = []
    for step, label in zip(STEPS, sign_labels):
        role = label_role(label)
        out.append({"step": step, "label": label, "workbook_role": role,
                    "roles": list(LABEL_ROLES.get(role, ()))})
    return out


def may_sign(user: dict, line: dict, dept_code: str, dept_id: str) -> tuple[bool, str]:
    """(allowed, reason) for one user on one line."""
    role = user.get("role")
    if role == "ADMIN":
        return False, "the system administrator does not sign department reports"
    if role not in line["roles"]:
        return False, f"this line is signed by the {line['workbook_role']}"
    home = ROLE_HOME.get(role)
    if home == dept_code and str(user.get("department_id") or "") != str(dept_id):
        return False, f"this line is signed by the {line['workbook_role']} of this department"
    return True, ""


def next_step(active: dict) -> str | None:
    """The first unsigned line, given {step: signoff} of the active lines."""
    return next((s for s in STEPS if s not in active), None)
