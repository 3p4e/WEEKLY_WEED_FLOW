"""document_signoffs + document_events: three-step sign-off of department reports

Revision ID: 0075
Revises: 0074
Create Date: 2026-12-17

Phase 4 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md, decision D4. A
department's weekly report closes with three lines — prepared, reviewed,
approved — each signed by an authenticated user who re-enters their password
(app/signoff.py, app/api/signoffs.py).

document_signoffs — one row per signature. Append-only for the app role, like
qc_signatures (0061): SELECT + INSERT policies only, so the in-org app user can
neither rewrite nor delete a signature. When a report is reopened, its active
signatures are marked superseded (with the reason) through the privileged
pool inside the reopen transaction — they stay on record. At most one active
signature per line of a report (partial unique index).

document_events — the week log of a report (signed, reopened), append-only
the same way.
"""
from alembic import op

revision = "0075"
down_revision = "0074"
branch_labels = None
depends_on = None


def _grants(t: str) -> str:
    return f"""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
            GRANT SELECT, INSERT ON public.{t} TO app_user;
          END IF;
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON public.{t} TO app_admin;
          END IF;
        END $$;
        """


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE public.document_signoffs (
            id uuid DEFAULT gen_random_uuid() NOT NULL,
            org_id uuid NOT NULL,
            document_id uuid NOT NULL,
            department_id uuid,
            step text NOT NULL,
            role_label text NOT NULL,
            signer_id uuid NOT NULL,
            signer_name text NOT NULL,
            signer_role text NOT NULL,
            statement text NOT NULL,
            signed_at timestamp with time zone DEFAULT now() NOT NULL,
            superseded_at timestamp with time zone,
            superseded_by uuid,
            superseded_reason text,
            CONSTRAINT document_signoffs_pkey PRIMARY KEY (id),
            CONSTRAINT document_signoffs_document_id_fkey FOREIGN KEY (document_id)
                REFERENCES public.weekly_documents(id) ON DELETE RESTRICT,
            CONSTRAINT document_signoffs_department_id_fkey FOREIGN KEY (department_id)
                REFERENCES public.departments(id) ON DELETE RESTRICT,
            CONSTRAINT document_signoffs_step_check CHECK (step = ANY (ARRAY[
                'prepared'::text, 'reviewed'::text, 'approved'::text])),
            CONSTRAINT document_signoffs_superseded_check CHECK (
                (superseded_at IS NULL) = (superseded_reason IS NULL))
        )
        """
    )
    op.execute("CREATE UNIQUE INDEX document_signoffs_active_step_key ON public.document_signoffs"
               " USING btree (document_id, step) WHERE (superseded_at IS NULL)")
    op.execute("CREATE INDEX document_signoffs_document_id_idx ON public.document_signoffs"
               " USING btree (document_id)")
    op.execute("CREATE INDEX document_signoffs_department_id_idx ON public.document_signoffs"
               " USING btree (department_id)")
    op.execute(
        """
        CREATE TABLE public.document_events (
            id uuid DEFAULT gen_random_uuid() NOT NULL,
            org_id uuid NOT NULL,
            document_id uuid NOT NULL,
            action text NOT NULL,
            actor_id uuid NOT NULL,
            actor_name text,
            reason text,
            detail jsonb DEFAULT '{}'::jsonb NOT NULL,
            created_at timestamp with time zone DEFAULT now() NOT NULL,
            CONSTRAINT document_events_pkey PRIMARY KEY (id),
            CONSTRAINT document_events_document_id_fkey FOREIGN KEY (document_id)
                REFERENCES public.weekly_documents(id) ON DELETE RESTRICT,
            CONSTRAINT document_events_action_check CHECK (action = ANY (ARRAY[
                'signed'::text, 'reopened'::text]))
        )
        """
    )
    op.execute("CREATE INDEX document_events_document_id_idx ON public.document_events"
               " USING btree (document_id, created_at)")

    for t in ("document_signoffs", "document_events"):
        op.execute(f"ALTER TABLE ONLY public.{t} FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{t} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY org_isolation_select ON public.{t}"
                   " FOR SELECT USING ((org_id = app.current_org_id()))")
        op.execute(f"CREATE POLICY org_isolation_insert ON public.{t}"
                   " FOR INSERT WITH CHECK ((org_id = app.current_org_id()))")
        op.execute(f"CREATE TRIGGER audit_{t} AFTER INSERT OR DELETE OR UPDATE ON public.{t}"
                   " FOR EACH ROW EXECUTE FUNCTION app.fn_audit_row()")
        op.execute(_grants(t))


def downgrade() -> None:
    op.execute("DROP TABLE public.document_events")
    op.execute("DROP TABLE public.document_signoffs")
