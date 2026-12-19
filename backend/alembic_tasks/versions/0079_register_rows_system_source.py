"""register_rows.source may be 'system' — a row that mirrors a WWF record

Revision ID: 0079
Revises: 0078
Create Date: 2026-12-19

Stage 2 of docs/IMPROVEMENT-PLAN-2026-12.md (one source of truth). A weekly
register row that repeats a record another WWF module owns (a harvest, an IPM
application, an OOS investigation, an approved CoQ) is no longer typed a
second time: app/api/linked.py writes it from the owning record with
source='system' and a row_ref naming that record. Such a row is read-only in
the register; it is corrected where the record lives.
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0079"
down_revision: Union[str, None] = "0078"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE register_rows DROP CONSTRAINT register_rows_source_check")
    op.execute("ALTER TABLE register_rows ADD CONSTRAINT register_rows_source_check"
               " CHECK (source = ANY (ARRAY['app'::text, 'workbook'::text, 'system'::text]))")


def downgrade() -> None:
    # the mirrored rows become ordinary rows; nothing is lost
    op.execute("UPDATE register_rows SET source='app' WHERE source='system'")
    op.execute("ALTER TABLE register_rows DROP CONSTRAINT register_rows_source_check")
    op.execute("ALTER TABLE register_rows ADD CONSTRAINT register_rows_source_check"
               " CHECK (source = ANY (ARRAY['app'::text, 'workbook'::text]))")
