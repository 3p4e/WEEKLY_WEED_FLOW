"""D1: add the QP and Procurement departments the workbooks have and WWF lacked.

Decision D1 (docs/CONSOLIDATION-WORKBOOKS-2026-12.md, accepted 17.12.2026):
keep WWF's department codes and add the two departments the nine department
workbooks define that WWF had no row for — `qp` (Qualified Person) and
`procurement`.

Back-filled only for organisations that already have departments (a real,
configured org). An org with none has not set its structure up yet, and gets
them from POST /workbook/departments/sync with the rest of the catalogue.
`departments` forces RLS, so each org's insert runs with app.org_id set to
that org (the audit trigger records the actor as 'system'). Idempotent:
ON CONFLICT (org_id, code) DO NOTHING keeps any department an admin already
created under these codes.

Downgrade removes the two departments only where nothing references them
(no task, document or user scope points at them): a department that has
been used is production data and is left in place.

Revision ID: 0073
Revises: 0072
"""
from alembic import op

revision = "0073"
down_revision = "0072"
branch_labels = None
depends_on = None

_NEW = (
    ("qp", "Qualified Person (QP)", "Квалификувано лице (QP)"),
    ("procurement", "Procurement", "Набавки"),
)


def upgrade() -> None:
    values = ", ".join(f"('{c}', '{en}', '{mk}')" for c, en, mk in _NEW)
    op.execute(f"""
DO $$
DECLARE o uuid;
BEGIN
  FOR o IN SELECT DISTINCT org_id FROM public.departments LOOP
    PERFORM set_config('app.org_id', o::text, true);
    INSERT INTO public.departments(org_id, code, name, name_mk)
    SELECT o, v.code, v.name, v.name_mk FROM (VALUES {values}) AS v(code, name, name_mk)
    ON CONFLICT (org_id, code) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.org_id', '', true);
END $$;
""")


def downgrade() -> None:
    op.execute("""
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, org_id FROM public.departments WHERE code IN ('qp', 'procurement') LOOP
    PERFORM set_config('app.org_id', r.org_id::text, true);
    IF NOT EXISTS (SELECT 1 FROM public.tasks WHERE department_id = r.id)
       AND NOT EXISTS (SELECT 1 FROM public.weekly_documents WHERE department_id = r.id)
       AND NOT EXISTS (SELECT 1 FROM public.workbook_imports WHERE department_id = r.id)
       AND NOT EXISTS (SELECT 1 FROM public.departments WHERE parent_id = r.id) THEN
      DELETE FROM public.departments WHERE id = r.id;
    END IF;
  END LOOP;
  PERFORM set_config('app.org_id', '', true);
END $$;
""")
