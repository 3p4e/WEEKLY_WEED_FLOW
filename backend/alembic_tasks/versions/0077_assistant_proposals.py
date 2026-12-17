"""assistant_proposals: the assistant proposes register changes, a person confirms

Revision ID: 0077
Revises: 0076
Create Date: 2026-12-17

Phase 7 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md. In the workbooks the chat
answers with an `<<<ACTIONS>>>` list (add / edit / delete a row), the browser
shows each one with a checkbox, and "Apply the ticked ones" writes them with a
one-click undo. The workbook did that with a provider key held in the browser.
WWF keeps the model server-side (the Letta binding `register_assist`) and keeps
the proposal server-side too: what can be applied is exactly what the model
proposed and the server checked, plus the person's own edits to those fields.

One row per request. `actions` is the checked list ({op, place, row?, fields,
old?, why}); `dropped` is what the server refused and why. When the person
applies, `result` records each written row with its before-image, so the
proposal can be undone while nobody else has changed those rows since.
status: pending → applied | discarded; applied → undone.
"""
from alembic import op

revision = "0077"
down_revision = "0076"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE public.assistant_proposals (
            id uuid DEFAULT gen_random_uuid() NOT NULL,
            org_id uuid NOT NULL,
            department_id uuid NOT NULL,
            mode text NOT NULL,
            period_key text NOT NULL,
            request text NOT NULL,
            summary text,
            actions jsonb DEFAULT '[]'::jsonb NOT NULL,
            dropped jsonb DEFAULT '[]'::jsonb NOT NULL,
            status text DEFAULT 'pending'::text NOT NULL,
            result jsonb,
            created_by uuid NOT NULL,
            created_at timestamp with time zone DEFAULT now() NOT NULL,
            decided_by uuid,
            decided_at timestamp with time zone,
            CONSTRAINT assistant_proposals_pkey PRIMARY KEY (id),
            CONSTRAINT assistant_proposals_department_id_fkey FOREIGN KEY (department_id)
                REFERENCES public.departments(id) ON DELETE RESTRICT,
            CONSTRAINT assistant_proposals_status_check CHECK (status = ANY (ARRAY[
                'pending'::text, 'applied'::text, 'discarded'::text, 'undone'::text]))
        )
        """
    )
    op.execute("CREATE INDEX assistant_proposals_department_id_idx"
               " ON public.assistant_proposals USING btree (department_id, period_key)")
    t = "assistant_proposals"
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
    op.execute("DROP TABLE public.assistant_proposals")
