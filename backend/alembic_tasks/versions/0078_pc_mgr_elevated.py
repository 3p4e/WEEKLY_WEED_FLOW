"""PC_MGR in the tasks DB's app.is_elevated() — the twin of users migration 0014

Revision ID: 0078
Revises: 0077
Create Date: 2026-12-17

Owner decision D6: the Procurement department gets a manager role, PC_MGR,
which signs its report's "Procurement Officer" line. The tasks DB carries its
own copy of app.is_elevated() (see 0009 and 0064); without this the new
manager would be elevated in one database and base staff in the other.
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0078"
down_revision: Union[str, None] = "0077"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ELEVATED_NEW = ("'ADMIN','OWNER','CEO','COO','QA_MGR','QC_MGR','PR_MGR','WH_MGR',"
                 "'SE_MGR','CU_MGR','IR_MGR','MU_MGR','PC_MGR','QP'")
_ELEVATED_OLD = ("'ADMIN','OWNER','CEO','COO','QA_MGR','QC_MGR','PR_MGR','WH_MGR',"
                 "'SE_MGR','CU_MGR','IR_MGR','MU_MGR','QP'")


def upgrade() -> None:
    op.execute("CREATE OR REPLACE FUNCTION app.is_elevated() RETURNS boolean"
               f" LANGUAGE sql STABLE AS $$ SELECT app.current_role() IN ({_ELEVATED_NEW}) $$")


def downgrade() -> None:
    op.execute("CREATE OR REPLACE FUNCTION app.is_elevated() RETURNS boolean"
               f" LANGUAGE sql STABLE AS $$ SELECT app.current_role() IN ({_ELEVATED_OLD}) $$")
