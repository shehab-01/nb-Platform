"""
api.routers.production_runs: the money side of a batch production — paid
slots, Meta ad spend in dollars, courier revenue, and profit. No database.

Run from backend/:  python -m pytest tests -q
"""
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from api.models import ProductionAdCost, ProductionRevenue
from api.routers.production_runs import _unpaid, ad_amount, figures, run_out
from api.schemas import ProductionAdCostIn, ProductionRevenueIn
from test_production_runs import order, run_from, slot

PAID = datetime(2026, 11, 26, 10, 0, tzinfo=timezone.utc)


def test_ad_spend_is_dollars_times_the_rate_in_whole_taka():
    assert ad_amount(Decimal("10"), Decimal("130")) == 1300
    assert ad_amount(Decimal("12.40"), Decimal("130")) == 1612
    # Half up: $0.05 at 130 is ৳6.5, so ৳7.
    assert ad_amount(Decimal("0.05"), Decimal("130")) == 7


def test_the_rate_defaults_to_130():
    assert ProductionAdCostIn(on_day=date(2026, 11, 26), usd="20").rate == Decimal(130)
    with pytest.raises(ValidationError):
        ProductionAdCostIn(on_day=date(2026, 11, 26), usd="0")


def test_revenue_must_be_something():
    with pytest.raises(ValidationError):
        ProductionRevenueIn(on_day=date(2026, 11, 26), amount=0)


def _run_with_money():
    run = run_from(order())
    first = slot(run, 1, 1200)
    slot(run, 2, 786)
    first.paid_at = PAID
    run.ad_costs.append(
        ProductionAdCost(id=1, on_day=date(2026, 11, 20), usd=Decimal("10"), rate=Decimal("130"), amount=1300)
    )
    run.ad_costs.append(
        ProductionAdCost(id=2, on_day=date(2026, 11, 21), usd=Decimal("5.50"), rate=Decimal("125"), amount=688)
    )
    run.revenues.append(ProductionRevenue(id=1, on_day=date(2026, 11, 25), amount=50_000))
    return run, first


def test_ads_count_in_the_total_and_profit_is_revenue_less_it():
    run, _ = _run_with_money()
    f = figures(run)
    assert f["ads_cost"] == 1300 + 688
    assert f["total_cost"] == f["materials_cost"] + f["slots_cost"] + 1988
    assert f["revenue"] == 50_000
    assert f["profit"] == 50_000 - f["total_cost"]


def test_paid_and_due_split_the_slots_cost():
    run, first = _run_with_money()
    f = figures(run)
    assert f["slots_paid"] == first.total_cost
    assert f["slots_paid"] + f["slots_due"] == f["slots_cost"]


def test_the_page_gets_the_entries_and_the_next_rate():
    run, _ = _run_with_money()
    out = run_out(run)
    assert [a.amount for a in out.ad_costs] == [1300, 688]
    assert out.ad_rate == 125  # the last one used
    assert out.slot_list[0].paid_at == PAID
    assert out.slot_list[1].paid_at is None
    assert out.profit == out.revenue - out.total_cost


def test_a_paid_slot_is_locked():
    run, first = _run_with_money()
    with pytest.raises(HTTPException) as err:
        _unpaid(first)
    assert err.value.status_code == 409
    _unpaid(run.slots[1])  # still due: may change


def test_a_paid_slots_invoice_says_paid_and_when():
    import io

    from docx import Document

    from api.models import User
    from api.services.production_invoice import invoice_context, render_docx

    run, first = _run_with_money()
    first.paid_by = User(email="shehab@example.com", name="Shehab", nickname=None)
    now = datetime(2026, 11, 26, 18, 0)
    ctx = invoice_context(run, first, store="Eco-Tine", generated_by="Shehab", now=now)
    # 10:00 UTC is 4:00 PM in Dhaka.
    assert (ctx["paid"], ctx["paid_on"], ctx["paid_at"]) == (True, "26 Nov 2026", "26 Nov 2026, 4:00 PM")
    doc = Document(io.BytesIO(render_docx(ctx)))
    text = "\n".join(
        [p.text for p in doc.paragraphs]
        + [c.text for t in doc.tables for r in t.rows for c in r.cells]
    )
    for expected in ("PAID · 26 Nov 2026", "Total paid", "Paid in full on 26 Nov 2026, 4:00 PM", "marked by Shehab"):
        assert expected in text

    unpaid = invoice_context(run, run.slots[1], store="Eco-Tine", generated_by="Shehab", now=now)
    assert unpaid["paid"] is False
    doc = Document(io.BytesIO(render_docx(unpaid)))
    text = "\n".join(c.text for t in doc.tables for r in t.rows for c in r.cells)
    assert "Total payable" in text and "PAID" not in text
