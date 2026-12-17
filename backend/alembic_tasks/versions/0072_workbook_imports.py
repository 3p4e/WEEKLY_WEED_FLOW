"""workbook_imports: lossless archive of department-workbook export files

Revision ID: 0072
Revises: 0071
Create Date: 2026-12-17

Phase 1 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md. The department workbooks
(the single-file HTML platform built in CoA_TRACK) export two JSON formats:
`pp-weekly-dept/2` (one department-week) and `pp-dept-annual/1` (one
department-year). Their tasks go into `tasks` through the capture pipeline;
everything else in the file (per-department registers, signatures,
highlights, the issues register, annual/operational/plan-budget sections)
has no table yet, so the whole file is kept here, one row per
(org, format, department, period). Later phases read their data back out of
this archive.

The replacement rule is the workbook executive's own (`mayReplace`): an older
`generated` never replaces a newer one, and a draft does not replace a
submitted file without an explicit force. That rule lives in the API; the
table only keeps the counters needed to see that it happened.
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0072"
down_revision: Union[str, Sequence[str], None] = "0071"
branch_labels = None
depends_on = None

_TBL = "workbook_imports"


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE public.workbook_imports (
            id uuid DEFAULT gen_random_uuid() NOT NULL,
            org_id uuid NOT NULL,
            format text NOT NULL,
            dept_code text NOT NULL,
            department_id uuid,
            period_key text NOT NULL,
            status text NOT NULL,
            generated_at timestamp with time zone,
            payload jsonb NOT NULL,
            tasks_created integer DEFAULT 0 NOT NULL,
            tasks_updated integer DEFAULT 0 NOT NULL,
            tasks_skipped integer DEFAULT 0 NOT NULL,
            replaced_count integer DEFAULT 0 NOT NULL,
            imported_by uuid NOT NULL,
            created_at timestamp with time zone DEFAULT now() NOT NULL,
            updated_at timestamp with time zone DEFAULT now() NOT NULL,
            CONSTRAINT workbook_imports_pkey PRIMARY KEY (id),
            CONSTRAINT workbook_imports_org_format_dept_period_key
                UNIQUE (org_id, format, dept_code, period_key),
            CONSTRAINT workbook_imports_department_id_fkey FOREIGN KEY (department_id)
                REFERENCES public.departments(id) ON DELETE SET NULL,
            CONSTRAINT workbook_imports_format_check CHECK (format = ANY (ARRAY[
                'pp-weekly-dept/2'::text, 'pp-dept-annual/1'::text])),
            CONSTRAINT workbook_imports_status_check CHECK (status = ANY (ARRAY[
                'draft'::text, 'submitted'::text]))
        )
        """
    )
    op.execute(
        "CREATE INDEX workbook_imports_org_period_idx ON public.workbook_imports"
        " USING btree (org_id, period_key)"
    )
    op.execute(
        "CREATE INDEX workbook_imports_department_id_idx ON public.workbook_imports"
        " USING btree (department_id)"
    )

    # RLS + audit + grants: identical shape to 0065 / 0066 / 0068.
    op.execute(f"ALTER TABLE ONLY public.{_TBL} FORCE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE public.{_TBL} ENABLE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY org_isolation ON public.{_TBL}"
        f" USING ((org_id = app.current_org_id()))"
        f" WITH CHECK ((org_id = app.current_org_id()))"
    )
    op.execute(
        f"CREATE TRIGGER audit_{_TBL} AFTER INSERT OR DELETE OR UPDATE ON public.{_TBL}"
        f" FOR EACH ROW EXECUTE FUNCTION app.fn_audit_row()"
    )
    op.execute(
        """
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON public.workbook_imports TO app_user;
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON public.workbook_imports TO app_admin;
          END IF;
        END $$;
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE public.workbook_imports")
