"""department_sections + register_rows: the workbooks' configurable registers

Revision ID: 0074
Revises: 0073
Create Date: 2026-12-17

Phase 3 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md. Every department workbook
carries its own set of sections per mode (weekly registers such as QC's
"Samples and tests", QP's "Batch certification", Fertigation's NetaJet logs;
the annual, operational and plan-roadmap-budget sections; Cultivation's and
Production's plans). WWF had one hard-coded grid per department
(documents._TEMPLATE_REGISTRY) instead.

department_sections — each org's own, editable copy of a department's section
definitions, seeded from the catalogue (app/data/workbook_sections.json,
generated from the built workbooks). `definition` keeps the workbook's field
list, options, help text, numbering, sums and row rules as-is.

register_rows — the rows of a section for one period: an ISO week key
("2026-W51") for the weekly mode, a year ("2026") for the year modes. `data`
is the row as the workbook holds it (field key -> value). `row_ref` is the
row's stable key: the workbook's `pp-wb:<code>:<id>` for imported rows, a uuid
for rows entered in WWF. `source` says which, so a re-import replaces only
what the workbook file owns.

A section is never deleted out from under its rows (RESTRICT): a section the
catalogue drops is deactivated instead.
"""
from alembic import op

revision = "0074"
down_revision = "0073"
branch_labels = None
depends_on = None

_TABLES = ("department_sections", "register_rows")


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE public.department_sections (
            id uuid DEFAULT gen_random_uuid() NOT NULL,
            org_id uuid NOT NULL,
            department_id uuid NOT NULL,
            mode text NOT NULL,
            section_key text NOT NULL,
            position integer DEFAULT 0 NOT NULL,
            title text NOT NULL,
            title_mk text,
            kind text DEFAULT 'table'::text NOT NULL,
            definition jsonb DEFAULT '{}'::jsonb NOT NULL,
            source text DEFAULT 'app'::text NOT NULL,
            is_active boolean DEFAULT true NOT NULL,
            created_at timestamp with time zone DEFAULT now() NOT NULL,
            updated_at timestamp with time zone DEFAULT now() NOT NULL,
            CONSTRAINT department_sections_pkey PRIMARY KEY (id),
            CONSTRAINT department_sections_org_dept_mode_key UNIQUE (org_id, department_id, mode, section_key),
            CONSTRAINT department_sections_department_id_fkey FOREIGN KEY (department_id)
                REFERENCES public.departments(id) ON DELETE RESTRICT,
            CONSTRAINT department_sections_mode_check CHECK (mode = ANY (ARRAY[
                'weekly'::text, 'annual'::text, 'ops'::text, 'plan'::text, 'cplan'::text, 'dplan'::text])),
            CONSTRAINT department_sections_kind_check CHECK (kind = ANY (ARRAY[
                'table'::text, 'text'::text, 'auto'::text]))
        )
        """
    )
    op.execute(
        """
        CREATE TABLE public.register_rows (
            id uuid DEFAULT gen_random_uuid() NOT NULL,
            org_id uuid NOT NULL,
            section_id uuid NOT NULL,
            department_id uuid NOT NULL,
            period_key text NOT NULL,
            row_ref text NOT NULL,
            position integer DEFAULT 0 NOT NULL,
            data jsonb DEFAULT '{}'::jsonb NOT NULL,
            source text DEFAULT 'app'::text NOT NULL,
            created_by uuid,
            updated_by uuid,
            created_at timestamp with time zone DEFAULT now() NOT NULL,
            updated_at timestamp with time zone DEFAULT now() NOT NULL,
            CONSTRAINT register_rows_pkey PRIMARY KEY (id),
            CONSTRAINT register_rows_org_section_period_ref_key UNIQUE (org_id, section_id, period_key, row_ref),
            CONSTRAINT register_rows_section_id_fkey FOREIGN KEY (section_id)
                REFERENCES public.department_sections(id) ON DELETE RESTRICT,
            CONSTRAINT register_rows_department_id_fkey FOREIGN KEY (department_id)
                REFERENCES public.departments(id) ON DELETE RESTRICT,
            CONSTRAINT register_rows_source_check CHECK (source = ANY (ARRAY['app'::text, 'workbook'::text])),
            CONSTRAINT register_rows_period_check CHECK (period_key ~ '^[0-9]{4}(-W[0-9]{2})?$')
        )
        """
    )
    op.execute("CREATE INDEX department_sections_department_id_idx ON public.department_sections"
               " USING btree (department_id)")
    op.execute("CREATE INDEX register_rows_org_dept_period_idx ON public.register_rows"
               " USING btree (org_id, department_id, period_key)")
    op.execute("CREATE INDEX register_rows_section_id_idx ON public.register_rows USING btree (section_id)")
    op.execute("CREATE INDEX register_rows_department_id_idx ON public.register_rows USING btree (department_id)")

    for t in _TABLES:
        op.execute(f"ALTER TABLE ONLY public.{t} FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{t} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY org_isolation ON public.{t}"
                   f" USING ((org_id = app.current_org_id()))"
                   f" WITH CHECK ((org_id = app.current_org_id()))")
        op.execute(f"CREATE TRIGGER audit_{t} AFTER INSERT OR DELETE OR UPDATE ON public.{t}"
                   f" FOR EACH ROW EXECUTE FUNCTION app.fn_audit_row()")
        op.execute(f"""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON public.{t} TO app_user;
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON public.{t} TO app_admin;
          END IF;
        END $$;
        """)


def downgrade() -> None:
    op.execute("DROP TABLE public.register_rows")
    op.execute("DROP TABLE public.department_sections")
