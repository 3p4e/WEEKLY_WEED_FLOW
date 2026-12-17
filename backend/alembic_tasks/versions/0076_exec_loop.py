"""exec_directives + exec_decisions: the executive loop back to the departments

Revision ID: 0076
Revises: 0075
Create Date: 2026-12-17

Phase 6 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md. In the workbooks the
executive page keeps a register of the decisions the departments ask for (their
weekly issues and the decision / recommendation lines of their year documents)
and a list of the CEO's tasks and directives, and sends both back to each
department as a `pp-exec-directives/1` file that lands in the department's plan,
section "Management directions". In WWF the loop runs on the shared database:

exec_directives — a task or directive from management to one department
(department_id) or to all (NULL).

exec_decisions — management's decision on one request. request_key is the
workbook's decision identity, so a request keeps its decision however often its
source is re-imported: `i:<dept>:iss:<issue row>` for a weekly issue,
`i:<dept>:<mode>.<section>:<row>:<line>` for a line of a year document.
The request text is stored as it read when it was decided, with the year
it belongs to (request_year): that year's plan is where the decision lands.

Both are ordinary org-isolated tables (a decision can be changed — the audit
trigger keeps every version).
"""
from alembic import op

revision = "0076"
down_revision = "0075"
branch_labels = None
depends_on = None

_TABLES = ("exec_directives", "exec_decisions")


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE public.exec_directives (
            id uuid DEFAULT gen_random_uuid() NOT NULL,
            org_id uuid NOT NULL,
            department_id uuid,
            title text NOT NULL,
            description text,
            owner_role text,
            due_date date,
            priority text DEFAULT 'medium'::text NOT NULL,
            status text DEFAULT 'open'::text NOT NULL,
            created_by uuid NOT NULL,
            created_at timestamp with time zone DEFAULT now() NOT NULL,
            updated_at timestamp with time zone DEFAULT now() NOT NULL,
            CONSTRAINT exec_directives_pkey PRIMARY KEY (id),
            CONSTRAINT exec_directives_department_id_fkey FOREIGN KEY (department_id)
                REFERENCES public.departments(id) ON DELETE RESTRICT,
            CONSTRAINT exec_directives_priority_check CHECK (priority = ANY (ARRAY[
                'high'::text, 'medium'::text, 'low'::text])),
            CONSTRAINT exec_directives_status_check CHECK (status = ANY (ARRAY[
                'open'::text, 'in_progress'::text, 'completed'::text]))
        )
        """
    )
    op.execute(
        """
        CREATE TABLE public.exec_decisions (
            id uuid DEFAULT gen_random_uuid() NOT NULL,
            org_id uuid NOT NULL,
            request_key text NOT NULL,
            request_year integer NOT NULL,
            department_id uuid,
            source text NOT NULL,
            request_text text NOT NULL,
            decision text NOT NULL,
            note text,
            decided_by uuid NOT NULL,
            decided_at timestamp with time zone DEFAULT now() NOT NULL,
            CONSTRAINT exec_decisions_pkey PRIMARY KEY (id),
            CONSTRAINT exec_decisions_org_request_key UNIQUE (org_id, request_key),
            CONSTRAINT exec_decisions_department_id_fkey FOREIGN KEY (department_id)
                REFERENCES public.departments(id) ON DELETE RESTRICT,
            CONSTRAINT exec_decisions_decision_check CHECK (decision = ANY (ARRAY[
                'approved'::text, 'deferred'::text, 'rejected'::text, 'more_info'::text]))
        )
        """
    )
    op.execute("CREATE INDEX exec_directives_department_id_idx ON public.exec_directives USING btree (department_id)")
    op.execute("CREATE INDEX exec_decisions_department_id_idx ON public.exec_decisions USING btree (department_id)")
    for t in _TABLES:
        op.execute(f"ALTER TABLE ONLY public.{t} FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{t} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY org_isolation ON public.{t}"
                   " USING ((org_id = app.current_org_id())) WITH CHECK ((org_id = app.current_org_id()))")
        op.execute(f"CREATE TRIGGER audit_{t} AFTER INSERT OR DELETE OR UPDATE ON public.{t}"
                   " FOR EACH ROW EXECUTE FUNCTION app.fn_audit_row()")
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
    op.execute("DROP TABLE public.exec_decisions")
    op.execute("DROP TABLE public.exec_directives")
