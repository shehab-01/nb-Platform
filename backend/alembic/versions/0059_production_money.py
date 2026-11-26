"""Batch production money: paid slots, daily Meta ad cost, courier revenue

Revision ID: 0059
Revises: 0058
Create Date: 2026-11-26

A batch production (0056) knew only what making it cost. Eco-Tine wants to
see what it earned too, and whether each slot's maker has been paid:

  production_slots.paid_at / paid_by_id
      when the slot's invoice was paid, and by whom marked. Null: still due.
      A paid slot is locked, so what was paid and what it says never part.
  production_ad_costs
      the Meta ad spend while the production sells, one row per entry with
      its day. Typed in US dollars, as the ad account bills; turned into
      whole taka at the rate on the row (130 by default), so a later change
      of rate never rewrites a past day. Part of the production's cost.
  production_revenues
      what the courier pays out after delivery, in taka, entry by entry.
      Revenue − total cost is the production's profit.

New columns are nullable with nothing to fill (no slot was paid before);
new tables need no backfill. Every index starts with store_id.
"""
from alembic import op
import sqlalchemy as sa

revision = "0059"
down_revision = "0058"
branch_labels = None
depends_on = None


def _common() -> list[sa.Column]:
    return [
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column(
            "store_id",
            sa.BigInteger(),
            sa.ForeignKey("stores.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "run_id",
            sa.BigInteger(),
            sa.ForeignKey("production_runs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("on_day", sa.Date(), nullable=False),
    ]


def _stamps() -> list[sa.Column]:
    return [
        sa.Column("note", sa.String(length=200), nullable=True),
        sa.Column(
            "created_by_id",
            sa.BigInteger(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    ]


def upgrade() -> None:
    op.add_column(
        "production_slots", sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "production_slots",
        sa.Column(
            "paid_by_id",
            sa.BigInteger(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_table(
        "production_ad_costs",
        *_common(),
        sa.Column("usd", sa.Numeric(12, 2), nullable=False),
        sa.Column("rate", sa.Numeric(12, 2), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        *_stamps(),
    )
    op.create_index(
        "ix_production_ad_costs_store_run_day",
        "production_ad_costs",
        ["store_id", "run_id", "on_day"],
    )
    op.create_table(
        "production_revenues",
        *_common(),
        sa.Column("amount", sa.Integer(), nullable=False),
        *_stamps(),
    )
    op.create_index(
        "ix_production_revenues_store_run_day",
        "production_revenues",
        ["store_id", "run_id", "on_day"],
    )


def downgrade() -> None:
    op.drop_index("ix_production_revenues_store_run_day", table_name="production_revenues")
    op.drop_table("production_revenues")
    op.drop_index("ix_production_ad_costs_store_run_day", table_name="production_ad_costs")
    op.drop_table("production_ad_costs")
    op.drop_column("production_slots", "paid_by_id")
    op.drop_column("production_slots", "paid_at")
