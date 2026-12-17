"""roles: add PC_MGR (Procurement Manager) — owner decision D6

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-17

The Procurement department joined WWF with the department workbooks (tasks
migration 0073, owner decision D1) but had no manager role, so its weekly
report's sign lines "Procurement Officer" and "Finance" had nobody who could
sign them. Owner decision D6 (17.12.2026): the Procurement manager signs the
"Procurement Officer" line; the CEO or the COO signs "Finance"
(app/signoff.py).

Role set after this migration, in ALL_ROLES order — the CHECK's ARRAY order
must match app/roles.py exactly, and CI byte-diffs schema.users.sql:

  ADMIN | OWNER | CEO | COO | QA_MGR | QC_MGR | PR_MGR | WH_MGR | SE_MGR |
  CU_MGR | IR_MGR | MU_MGR | PC_MGR | QP | USER

The tasks DB's own app.is_elevated() gains PC_MGR in tasks migration 0078;
neither is complete alone.
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0014"
down_revision: Union[str, None] = "0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ROLES_NEW = ("ARRAY['ADMIN'::text, 'OWNER'::text, 'CEO'::text, 'COO'::text, 'QA_MGR'::text,"
              " 'QC_MGR'::text, 'PR_MGR'::text, 'WH_MGR'::text, 'SE_MGR'::text,"
              " 'CU_MGR'::text, 'IR_MGR'::text, 'MU_MGR'::text, 'PC_MGR'::text, 'QP'::text, 'USER'::text]")
_ROLES_OLD = ("ARRAY['ADMIN'::text, 'OWNER'::text, 'CEO'::text, 'COO'::text, 'QA_MGR'::text,"
              " 'QC_MGR'::text, 'PR_MGR'::text, 'WH_MGR'::text, 'SE_MGR'::text,"
              " 'CU_MGR'::text, 'IR_MGR'::text, 'MU_MGR'::text, 'QP'::text, 'USER'::text]")

_ELEVATED_NEW = ("'ADMIN','OWNER','CEO','COO','QA_MGR','QC_MGR','PR_MGR','WH_MGR',"
                 "'SE_MGR','CU_MGR','IR_MGR','MU_MGR','PC_MGR','QP'")
_ELEVATED_OLD = ("'ADMIN','OWNER','CEO','COO','QA_MGR','QC_MGR','PR_MGR','WH_MGR',"
                 "'SE_MGR','CU_MGR','IR_MGR','MU_MGR','QP'")


def upgrade() -> None:
    op.execute("ALTER TABLE public.profiles DROP CONSTRAINT profiles_role_check")
    op.execute("ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check"
               f" CHECK ((role = ANY ({_ROLES_NEW})))")
    op.execute("CREATE OR REPLACE FUNCTION app.is_elevated() RETURNS boolean"
               f" LANGUAGE sql STABLE AS $$ SELECT app.current_role() IN ({_ELEVATED_NEW}) $$")


def downgrade() -> None:
    op.execute("ALTER TABLE public.profiles DROP CONSTRAINT profiles_role_check")
    op.execute("UPDATE public.profiles SET role='USER' WHERE role='PC_MGR'")
    op.execute("ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check"
               f" CHECK ((role = ANY ({_ROLES_OLD})))")
    op.execute("CREATE OR REPLACE FUNCTION app.is_elevated() RETURNS boolean"
               f" LANGUAGE sql STABLE AS $$ SELECT app.current_role() IN ({_ELEVATED_OLD}) $$")
