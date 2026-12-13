import re
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    computed_field,
    field_validator,
    model_validator,
)

from api.address import ADDRESS_RULE, valid_address
from api.config import settings
from api.models import OrderSource, OrderStatus, UserRole, UserStatus
from api.phone import bd_mobile
from api.services.courier import tracking_url

PHONE_RULE = "Phone must be an 11-digit Bangladeshi mobile number (01XXXXXXXXX)"


def _valid_bd_mobile(value: str) -> str:
    normalised = bd_mobile(value)
    if normalised is None:
        raise ValueError(PHONE_RULE)
    return normalised


class OrderCreate(BaseModel):
    customer_name: str = Field(min_length=1, max_length=120)
    # Stored in the courier's 01XXXXXXXXX form; anything else is a 422.
    phone: str = Field(min_length=6, max_length=32)
    address: str = Field(min_length=4, max_length=1000)
    quantity: int = Field(default=1, ge=1, le=50)
    # Which variant the customer picked (the size, on the landing page). Only
    # the id travels: the name and price are read from that row on the server,
    # so the browser can never set what an order costs. Absent from the old
    # storefront, which sells the default variant and nothing else.
    variant_id: int | None = None
    # Anything the customer wanted to tell us. Lands in the order's comment,
    # where staff already read and write notes.
    note: str = Field(default="", max_length=500)
    # The browser's draft key, when this visit had already autosaved a partial
    # form. It promotes that Incomplete row instead of creating a second one.
    draft_key: str | None = Field(default=None, min_length=8, max_length=64)

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return _valid_bd_mobile(value)

    # Only here, on the storefront's real submit: drafts (OrderDraft) keep a
    # half-typed address, and staff edits/manual orders may hold a rough one
    # until the confirmation call.
    @field_validator("address")
    @classmethod
    def _address(cls, value: str) -> str:
        if not valid_address(value):
            raise ValueError(ADDRESS_RULE)
        return value


class OrderDraft(BaseModel):
    """A partially filled storefront form, autosaved before it was submitted."""

    draft_key: str = Field(min_length=8, max_length=64)
    customer_name: str = Field(default="", max_length=120)
    phone: str = Field(default="", max_length=32)
    address: str = Field(default="", max_length=1000)


class OrderDraftOut(BaseModel):
    # Whether the draft was stored. Not stored when there is no usable phone
    # yet, or when this customer already has a real order.
    saved: bool


class TagCreate(BaseModel):
    label: str = Field(min_length=1, max_length=50)


class PathaoLocationIn(BaseModel):
    """Where Pathao should deliver, in its own ids. Sent whole: a zone implies
    its city, an area its zone, and all three null clears the location. The
    ids come from our own city/zone/area lists or from the parser; Pathao
    validates them again at booking time."""

    city_id: int | None = Field(default=None, ge=1)
    zone_id: int | None = Field(default=None, ge=1)
    area_id: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def _nested(self) -> "PathaoLocationIn":
        if self.zone_id is not None and self.city_id is None:
            raise ValueError("A zone needs its city")
        if self.area_id is not None and self.zone_id is None:
            raise ValueError("An area needs its zone")
        return self


class OrderLinePriceIn(BaseModel):
    """A new unit price for one of the order's lines. item_id 0 means the
    order's only line on orders written before line items existed."""

    item_id: int = Field(ge=0)
    unit_price: int = Field(ge=0, le=1_000_000)


class OrderPricingIn(BaseModel):
    """Staff repricing an order on the phone: new unit prices for its lines
    and a discount off their sum. The server works out the total; nothing
    here names one, so a tampered browser cannot set it directly."""

    lines: list[OrderLinePriceIn] = Field(min_length=1, max_length=50)
    discount: int = Field(default=0, ge=0, le=10_000_000)


class OrderUpdate(BaseModel):
    status: OrderStatus | None = None
    # Absent leaves the prices alone; present reprices the order.
    pricing: OrderPricingIn | None = None
    printed: bool | None = None
    courier: bool | None = None
    comment: str | None = Field(default=None, max_length=2000)
    customer_name: str | None = Field(default=None, min_length=1, max_length=120)
    phone: str | None = Field(default=None, min_length=6, max_length=32)
    address: str | None = Field(default=None, min_length=4, max_length=1000)
    # Absent leaves the delivery location alone; present replaces it.
    pathao_location: PathaoLocationIn | None = None

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return None if value is None else _valid_bd_mobile(value)


class OrderTagOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    label: str
    created_by_name: str | None
    created_by_nickname: str | None = None
    created_at: datetime


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    product_id: int | None = None
    variant_id: int | None = None
    product_name: str
    unit_price: int
    quantity: int

    @computed_field
    @property
    def line_total(self) -> int:
        return self.unit_price * self.quantity


class FraudCourierOut(BaseModel):
    name: str
    logo: str | None = None
    total: int = 0
    success: int = 0
    cancel: int = 0
    success_rate: float | None = None


class FraudReportOut(BaseModel):
    id: str
    name: str | None = None
    details: str | None = None
    created_at: str | None = None
    courier_name: str | None = None
    courier_logo: str | None = None


class FraudCheckOut(BaseModel):
    """A BDCourier lookup for a phone: courier delivery history and any fraud
    reports filed against it. `error` set means BDCourier could not answer
    that time.

    pathao_rating/pathao_risk are a leftover from the old FraudBD provider;
    BDCourier never sets them, so they read null on every new check."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    checked_at: datetime
    total: int
    success: int
    cancel: int
    success_rate: Decimal | None
    pathao_rating: str | None
    pathao_risk: str | None
    couriers: list[FraudCourierOut] = []
    reports: list[FraudReportOut] = []
    error: str | None = None


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    customer_name: str
    phone: str
    address: str
    product_name: str
    quantity: int
    unit_price: int
    total_amount: int
    status: OrderStatus
    comment: str
    created_at: datetime
    updated_at: datetime
    source: OrderSource = OrderSource.website
    printed: bool = False
    courier: bool = False
    assigned_to: int | None = None
    assigned_to_name: str | None = None
    assigned_to_nickname: str | None = None
    assigned_at: datetime | None = None
    # Who last moved the status — the worker credited on each list.
    handled_by_name: str | None = None
    handled_by_nickname: str | None = None
    # Who confirmed it; kept through shipping and history.
    confirmed_by_name: str | None = None
    confirmed_by_nickname: str | None = None
    # Other orders this phone has placed in this store (abandoned forms not
    # counted). Filled in by the order list only; 0 elsewhere.
    previous_orders: int = 0
    tags: list[OrderTagOut] = []
    items: list[OrderItemOut] = []
    # The courier booking (api.services.courier): whose it is, its tracking
    # number, and the courier's last word on it.
    courier_provider: str | None = None
    courier_consignment_id: str | None = None
    courier_status: str | None = None
    courier_status_at: datetime | None = None
    courier_delivery_fee: int | None = None
    courier_sent_at: datetime | None = None
    # The booking it was moved off, when it was sent to the wrong courier.
    previous_courier_provider: str | None = None
    previous_consignment_id: str | None = None
    # The delivery location in Pathao's ids (parser or staff), and how sure
    # the parser was: high / medium / low, or "manual" once staff chose.
    pathao_city_id: int | None = None
    pathao_zone_id: int | None = None
    pathao_area_id: int | None = None
    pathao_address_confidence: str | None = None
    # Read to derive auto_captured; never serialised — it is the browser's key.
    draft_key: str | None = Field(default=None, exclude=True)

    @computed_field
    @property
    def courier_tracking_url(self) -> str | None:
        return tracking_url(self.courier_provider, self.courier_consignment_id, self.phone)

    @computed_field
    @property
    def previous_tracking_url(self) -> str | None:
        return tracking_url(
            self.previous_courier_provider, self.previous_consignment_id, self.phone
        )

    # From the model: "<store prefix>-<id>".
    order_no: str
    # The BDCourier check run for this phone, once it has (see api.services.bdcourier).
    fraud_check: FraudCheckOut | None = None

    @computed_field
    @property
    def claim_active(self) -> bool:
        """Someone has this order open right now. Decided here, against the
        server clock, so a staff laptop with the wrong time can't misjudge it."""
        if self.assigned_to is None or self.assigned_at is None:
            return False
        cutoff = datetime.now(timezone.utc) - timedelta(minutes=settings.claim_ttl_minutes)
        return self.assigned_at >= cutoff

    @computed_field
    @property
    def auto_captured(self) -> bool:
        """An abandoned storefront form, captured without anyone submitting it."""
        return self.draft_key is not None and self.status == OrderStatus.incomplete


class ClaimOut(BaseModel):
    """One held order, for the fast claims poll."""

    id: int
    assigned_to: int
    assigned_to_name: str | None
    assigned_to_nickname: str | None
    assigned_at: datetime


class ClaimsOut(BaseModel):
    ttl_seconds: int
    claims: list[ClaimOut]


class OrderListOut(BaseModel):
    items: list[OrderOut]
    total: int
    page: int
    page_size: int
    pages: int


class OrderCountsOut(BaseModel):
    """Rows per status, zero-filled, for the sidebar counters."""

    counts: dict[str, int]


class BulkOrderUpdate(BaseModel):
    """One change applied to many orders: a status move or a fulfilment flag."""

    order_ids: list[int] = Field(min_length=1, max_length=200)
    status: OrderStatus | None = None
    printed: bool | None = None
    courier: bool | None = None


class BulkSkipped(BaseModel):
    order_id: int
    order_no: str
    reason: str


class BulkOrderResult(BaseModel):
    updated: list[OrderOut]
    skipped: list[BulkSkipped]


# Couriers are called one order at a time (only the per-order endpoint hands
# back a consignment id), so a batch's wall time grows with its length. Twenty
# keeps a request well inside Cloudflare's 100s proxy timeout; the admin splits
# a larger selection and sends the batches back to back.
COURIER_BATCH_LIMIT = 20

CourierName = Literal["pathao", "carrybee"]


class CourierSendIn(BaseModel):
    order_ids: list[int] = Field(min_length=1, max_length=COURIER_BATCH_LIMIT)
    # Which courier to book with. Ignored by refresh, which asks each order's
    # own courier.
    courier: CourierName = "pathao"
    # Temporary escape hatch for parcels booked with the wrong courier: lets
    # an order already booked with a *different* courier be booked again with
    # this one. The old booking is not cancelled here — staff cancel it on
    # the other courier's panel. Ignored by refresh.
    rebook: bool = False


class CourierFailure(BaseModel):
    order_id: int
    order_no: str
    error: str


class CourierSendOut(BaseModel):
    orders: list[OrderOut]
    failed: list[CourierFailure]


class CourierOption(BaseModel):
    """A courier the store can book with now (switched on and configured)."""

    name: CourierName
    label: str
    sandbox: bool


class CourierSyncFailure(BaseModel):
    order_id: int
    order_no: str
    consignment_id: str
    error: str


class CourierSyncRunOut(BaseModel):
    """A staff-started full sync with one courier and how far it has got."""

    id: int
    courier: CourierName
    # running | stopping | done | stopped | failed | interrupted
    status: str
    total: int
    checked: int
    changed: int
    delivered: int
    failed: int
    failures: list[CourierSyncFailure]
    error: str | None
    started_at: datetime
    finished_at: datetime | None


class AddressParseIn(BaseModel):
    address: str = Field(min_length=1, max_length=1000)


class AddressParseOut(BaseModel):
    """Pathao's address parser, normalised (api.services.pathao_address).
    matched=False for a miss and for every kind of failure alike: the form
    treats both the same way, by leaving the dropdowns to staff."""

    matched: bool
    city_id: int | None = None
    city_name: str | None = None
    zone_id: int | None = None
    zone_name: str | None = None
    area_id: int | None = None
    area_name: str | None = None
    confidence: str = "low"


class PathaoPlaceOut(BaseModel):
    """One city, zone or area from Pathao's lists."""

    id: int
    name: str


class PathaoStatusOut(BaseModel):
    enabled: bool
    sandbox: bool
    base_url: str
    store_id: int
    unit_weight_kg: float
    stores: list[dict] = []
    error: str | None = None


class CarrybeeStatusOut(BaseModel):
    """The Settings page's Carrybee connection test, with saved credentials."""

    configured: bool
    sandbox: bool
    base_url: str
    store_id: str
    stores: list[dict] = []
    error: str | None = None


class CourierSplit(BaseModel):
    """One courier's share of a period's parcels."""

    courier: CourierName
    # Booked with this courier.
    sent: int = 0
    delivered: int = 0
    returned: int = 0
    # Booked, not delivered or returned yet.
    in_transit: int = 0


class DashboardTotals(BaseModel):
    """A month's headline figures."""

    # Landed from the site and from staff.
    orders: int
    # Won from anywhere: the site, staff, and recovered leads.
    confirmed: int
    # Reported delivered by the courier.
    delivered: int
    # The same month's parcels by courier, for every courier that has any.
    couriers: list[CourierSplit] = []
    # The confirmed figure by where the parcel went: "pathao", "carrybee",
    # or "none" for not sent yet. Sums to confirmed.
    confirmed_by_courier: dict[str, int] = {}


class DashboardPeriod(BaseModel):
    """The chosen days' orders by where they stand now, and the leads apart."""

    landed: int
    # Still exactly where they arrived: nobody has moved them yet.
    processing: int
    # From the site, from staff, and leads that were recovered.
    confirmed: int
    no_response: int
    cancelled: int
    # Taken by staff over a call, WhatsApp or Messenger.
    manual: int
    leads: int
    leads_processing: int
    leads_confirmed: int
    # The chosen days' orders booked with each courier, by where they are now.
    couriers: list[CourierSplit] = []
    # The confirmed figure by where the parcel went, as on DashboardTotals.
    confirmed_by_courier: dict[str, int] = {}
    # Parcels booked with each courier during the chosen days, by booking
    # time rather than order date — what the couriers' own panels count.
    sent_by_courier: dict[str, int] = {}


class Performer(BaseModel):
    user_id: int
    name: str
    nickname: str | None = None
    confirmed: int
    # Every status change they made, confirmations included.
    handled: int


class DashboardOut(BaseModel):
    date_from: date
    date_to: date
    # "2026-09": the month the top row describes — the one date_to falls in.
    month: str
    this_month: DashboardTotals
    last_month: DashboardTotals
    period: DashboardPeriod
    performers: list[Performer]
    # The same ranking over orders recovered from the Incomplete list only,
    # and everyone in it rather than the top five.
    lead_performers: list[Performer] = []


class ActivityOut(BaseModel):
    """One thing a staff member did to an order, for the performer history."""

    id: int
    order_id: int
    order_no: str
    customer_name: str
    event_type: str
    old_status: str | None = None
    new_status: str | None = None
    note: str | None = None
    created_at: datetime


class StaffDayStats(BaseModel):
    """One person's work on one Dhaka day, for the staff stats page.

    handled, no_response and cancelled count what they did that day.
    confirmed and everything after it count the orders whose final
    confirmation was theirs that day, judged by where those orders are now —
    so delivered keeps filling in for a few days after the day it belongs to.
    """

    user_id: int
    day: date
    handled: int = 0
    no_response: int = 0
    cancelled: int = 0
    confirmed: int = 0
    from_incomplete: int = 0
    delivered: int = 0
    returned: int = 0
    # Sent to the courier, not yet delivered or returned.
    in_transit: int = 0


class StaffMember(BaseModel):
    user_id: int
    name: str
    nickname: str | None = None


class StaffStatsOut(BaseModel):
    # "2026-10"
    month: str
    staff: list[StaffMember]
    days: list[StaffDayStats]


class DeliveryTeamDay(BaseModel):
    """The orders confirmed on one Dhaka day and where their parcels are now."""

    day: date
    # Handed to a courier.
    sent: int = 0
    delivered: int = 0
    returned: int = 0
    # With the courier, not yet delivered or returned.
    in_transit: int = 0


class DeliveryTeamOut(BaseModel):
    """The whole store's parcels for a month, by the day each order was
    confirmed: confirmed on 31 December and delivered on 10 January is
    December's. Manual orders count — they are parcels like any other."""

    # "2026-10"
    month: str
    sent: int
    delivered: int
    returned: int
    in_transit: int
    days: list[DeliveryTeamDay]
    # The month's parcels by courier, for every courier that has any.
    couriers: list[CourierSplit] = []


class StaffDayOrder(BaseModel):
    """An order credited to someone on a day, as it stands now."""

    order_id: int
    order_no: str
    customer_name: str
    source: str
    status: str
    courier_provider: str | None = None
    courier_status: str | None = None
    # The courier's tracking number, once the parcel is booked.
    consignment_id: str | None = None
    delivered: bool
    confirmed_at: datetime


class OrderStatsOut(BaseModel):
    total: int
    in_progress: int
    confirmed: int
    cancelled: int
    revenue: int
    incomplete: int


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    name: str
    nickname: str | None = None
    picture_url: str | None
    role: UserRole
    status: UserStatus
    created_at: datetime
    last_active_at: datetime | None

    @computed_field
    @property
    def crm_admin(self) -> bool:
        """A CRM admin (tenancy.is_crm_admin): an address in
        PRODUCTION_ADMIN_EMAILS, not merely the super admin role."""
        return self.email.lower() in settings.production_admin_emails


class UserWithActivityOut(UserOut):
    memberships: list["MembershipOut"] = Field(default_factory=list)
    orders_confirmed: int = 0
    orders_shipped: int = 0
    # Super admin by server configuration (SUPER_ADMIN_EMAILS): the role is
    # re-applied on every request, so it cannot be taken away from here.
    pinned: bool = False


class UserUpdate(BaseModel):
    status: UserStatus | None = None
    role: UserRole | None = None
    # "" clears the nickname and falls back to the person's full name.
    nickname: str | None = Field(default=None, max_length=40)


class VariantOut(BaseModel):
    """One version of a product, as the admin sees it."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    product_id: int
    label: str
    default_quantity: int
    # Packets one of this option takes out of stock (stores.stock_enabled).
    stock_packets: int = 1
    unit_price: int
    sku: str
    is_default: bool
    image_path: str | None = Field(default=None, exclude=True)

    @computed_field
    @property
    def image_url(self) -> str | None:
        return f"/media/{self.image_path}" if self.image_path else None


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    variants: list[VariantOut] = []


class VariantSave(BaseModel):
    """One version as the editor sends it back. With an id it updates that
    row; without one it is new. Rows the product had that are missing from
    the list are deleted."""

    id: int | None = None
    label: str = Field(default="", max_length=120)
    default_quantity: int = Field(default=1, ge=1, le=99)
    stock_packets: int = Field(default=1, ge=1, le=1000)
    unit_price: int = Field(ge=1)
    sku: str = Field(min_length=1, max_length=64)
    is_default: bool = False


class ProductSave(BaseModel):
    """The whole product as the editor holds it, saved in one go: the name,
    the versions and the description. A product must have at least one version
    or there is nothing to sell, and exactly one of them is the default."""

    title: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=20000)
    variants: list[VariantSave] = Field(min_length=1, max_length=50)

    @model_validator(mode="after")
    def _one_default(self) -> "ProductSave":
        defaults = [v for v in self.variants if v.is_default]
        if len(defaults) > 1:
            raise ValueError("Only one version can be the default")
        if not defaults:
            # The editor always marks one; a client that did not gets the
            # first, which is what a customer would see first anyway.
            self.variants[0].is_default = True
        return self


class ProductSaveOut(BaseModel):
    product: ProductOut
    # The saved versions' ids in the order they were sent, so the browser can
    # attach a picture to a row that did not exist before this save.
    variant_ids: list[int]


class StorefrontProductOut(BaseModel):
    """What the old storefront sells: the active product's default variant,
    in the one-product shape that page was written against.

    Deliberately narrower than ProductOut: the storefront has no use for row
    ids, timestamps or the active flag, and this endpoint needs no auth.
    """

    title: str
    subtitle: str = ""
    default_quantity: int
    unit_price: int
    sku: str
    image_path: str | None = Field(default=None, exclude=True)

    @computed_field
    @property
    def image_url(self) -> str | None:
        return f"/media/{self.image_path}" if self.image_path else None


class StorefrontVariantOut(BaseModel):
    """One entry in the landing page's size picker."""

    id: int
    # The product and the size together, which is what the heading, the
    # picker and the order all show.
    title: str
    label: str
    default_quantity: int
    unit_price: int
    sku: str
    is_default: bool = False
    image_path: str | None = Field(default=None, exclude=True)
    # The resized WebP copies as a ready srcset ("…-w480.webp 480w, …"), and
    # the original's pixel size so the page reserves the right box. None for
    # an upload with no copies yet (backfill pending) or no picture at all;
    # the page then falls back to image_url alone.
    image_srcset: str | None = None
    image_width: int | None = None
    image_height: int | None = None

    @computed_field
    @property
    def image_url(self) -> str | None:
        return f"/media/{self.image_path}" if self.image_path else None


class StorefrontListingOut(BaseModel):
    """The landing page's whole offer: the active product, its description and
    the variants to choose between, the default first."""

    title: str
    description: str
    variants: list[StorefrontVariantOut]


class ManualOrderItem(BaseModel):
    """One line of a manually taken order. The name always comes from the
    catalogue server-side. The price does too, unless staff have overridden
    it for this line (a discount worked out on the phone) — bounded so a
    tampered browser cannot push it out of a sane range."""

    variant_id: int
    quantity: int = Field(default=1, ge=1, le=99)
    unit_price_override: int | None = Field(default=None, ge=0, le=1_000_000)


class ManualOrderCreate(BaseModel):
    """An order typed in by staff, over the phone or in person.

    Unlike the storefront's OrderCreate this carries a cart, skips the
    per-number cooldown (staff are talking to the customer, so a repeat is
    deliberate) and chooses which list the order lands in.
    """

    customer_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=6, max_length=32)
    address: str = Field(min_length=4, max_length=1000)
    items: list[ManualOrderItem] = Field(min_length=1, max_length=50)
    comment: str = Field(default="", max_length=2000)
    # "approved" drops the order straight into Confirmed; "manual" leaves it on
    # the Web Order List for someone to call through.
    approved: bool = True
    # A total staff negotiated on the phone, overriding the catalogue sum.
    # Line items still carry their catalogue prices; only the order's summary
    # total changes. None (the default) means "use the catalogue total" —
    # this is never sent for web orders, only ones staff typed in.
    total_override: int | None = Field(default=None, ge=0, le=10_000_000)
    # Where Pathao delivers, as the parser filled it in or staff picked it.
    pathao_location: PathaoLocationIn | None = None

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return _valid_bd_mobile(value)



class PhoneLookupOut(BaseModel):
    # Normalised to 01XXXXXXXXX, so the caller can see what was actually matched.
    phone: str
    # Orders this customer actually placed. Full OrderOut rather than a
    # summary: staff open the whole order from these rows, and a second
    # round-trip per row to fetch the rest would be wasted.
    orders: list[OrderOut] = []
    # Abandoned storefront forms: this number typed a form and never submitted
    # it. Kept apart from real orders because it means something different on a
    # call — nothing was ordered, so it is a lead to close, not a delivery to
    # explain.
    incomplete: list[OrderOut] = []


# --- Meta tracking -----------------------------------------------------------

# The browser Pixel events that get a server-side twin through POST /api/track.
# Purchase is not here: its server copy is sent by the order endpoint itself.
TRACK_EVENT_NAMES = ("PageView", "ViewContent", "AddToCart", "InitiateCheckout")


class TrackCustomData(BaseModel):
    """
    The parameters the browser Pixel already sends with these events, and
    nothing else — the schema forbids extra keys, so no PII can ride along.
    """

    model_config = ConfigDict(extra="forbid")

    content_ids: list[str] | None = Field(default=None, max_length=50)
    content_type: str | None = Field(default=None, max_length=32)
    value: float | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    num_items: int | None = Field(default=None, ge=0)

    @field_validator("content_ids")
    @classmethod
    def _ids(cls, value: list[str] | None) -> list[str] | None:
        if value is not None and any(len(item) > 64 for item in value):
            raise ValueError("content id too long")
        return value


class TrackEventIn(BaseModel):
    """
    A browser Pixel event, reported so the API can send the same event to the
    Conversions API with the same id. Meta deduplicates the pair; the server
    copy survives an ad blocker or a tab closed before the SDK loaded.
    """

    model_config = ConfigDict(extra="forbid")

    event_name: Literal["PageView", "ViewContent", "AddToCart", "InitiateCheckout"]
    # The browser's eventID. UUID only: the browser mints it, the server never
    # keys anything on it, and an arbitrary string would be a channel for junk.
    event_id: UUID
    event_source_url: str | None = Field(default=None, max_length=2048)
    custom_data: TrackCustomData | None = None
    # The Pixel cookies as the page read them. Normally redundant — the
    # browser sends them as request cookies and the web container's proxy
    # passes the Cookie header through — but a proxy that strips cookies would
    # otherwise silently cost every server event its browser match keys. The
    # API prefers the cookie header and falls back to these.
    fbp: str | None = Field(default=None, max_length=64, pattern=r"^fb\.\d\.\d+\.\d+$")
    fbc: str | None = Field(default=None, max_length=512, pattern=r"^fb\.\d\.\d+\.[\w.-]+$")


class CapiResendIn(BaseModel):
    """Which parked Conversions API events to resend; empty = the oldest 100."""

    ids: list[int] | None = Field(default=None, max_length=100)


class CapiFailedEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    attempts: int
    last_error: str
    payload: dict

    @computed_field
    @property
    def event_name(self) -> str:
        return str(self.payload.get("event_name", ""))

    @computed_field
    @property
    def event_id(self) -> str:
        return str(self.payload.get("event_id", ""))


# --- stores ------------------------------------------------------------------


class StoreConfigOut(BaseModel):
    """The store a storefront request resolved to. No secrets: this is read by
    the page renderer and could be read by anyone on the store's hostname."""

    id: int
    slug: str
    name: str
    template: str
    currency: str
    theme: dict
    content: dict[str, str]
    # srcset per content key, for keys whose picture is the store's own
    # upload (template defaults are served by next/image instead).
    content_srcset: dict[str, str] = {}
    host: str | None
    domains: list[str]
    # Public by nature (it is in the page source); the browser pixel needs it.
    meta_pixel_id: str = ""
    order_prefix: str = "NB"
    # How long a number that has ordered is refused another order; 0 = for
    # good. The order form words its refusal from it.
    order_cooldown_hours: int = 0


class StoreCheckStore(BaseModel):
    """The store a hostname resolved to, as /api/store-check reports it."""

    id: int
    slug: str
    name: str
    #: False for a store that exists but is not serving customers yet.
    active: bool


class StoreCheckOut(BaseModel):
    """The answer the admin's domain check reads. `platform` proves the reply
    came from this platform rather than whatever else the DNS points at;
    `store` is null when the hostname is mapped to no store here."""

    platform: str
    store: StoreCheckStore | None = None


class DomainHealthOut(BaseModel):
    """One of a store's hostnames, and what a live probe of it found."""

    host: str
    is_primary: bool
    #: The hostname is in store_domains (always true for a store's own rows).
    resolved: bool
    resolved_store_id: int | None = None
    #: ok | not_published | wrong_store | unreachable | tls_error | http_error
    status: str
    #: One line for the admin's tooltip.
    detail: str
    http_status: int | None = None
    #: The store the hostname actually answered for, when it named one.
    reached_store_slug: str | None = None


class StoreHealthOut(BaseModel):
    """Whether a store's domains serve it — deliberately alongside
    `is_active`, never instead of it: the two disagree often enough that the
    admin shows both."""

    store_id: int
    is_active: bool
    domains: list[DomainHealthOut]


class StoreDirectoryEntry(BaseModel):
    slug: str
    name: str
    domains: list[str]


class StoreAccessOut(BaseModel):
    """A store the signed-in user may open, and as what."""

    store_id: int
    slug: str
    name: str
    subtitle: str | None = None
    role: str
    template: str
    # Which Production pages the store uses: "cooking" or "batch".
    production_mode: str = "cooking"
    # Keeps a stock of packets: the Stock page and "Packets" on each option.
    stock_enabled: bool = False
    # May open this store's CRM (always true for a super admin).
    crm: bool = False
    # The Production pages: "admin", "write" or null (no access).
    production: str | None = None
    # May send a production to Expenses here (tenancy.StoreAccess.production_send).
    production_send: bool = False


class StoreOut(BaseModel):
    """A store as the platform admin sees it."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    subtitle: str | None
    template: str
    currency: str
    order_prefix: str
    theme: dict
    order_cooldown_hours: int
    production_mode: str = "cooking"
    stock_enabled: bool = False
    is_active: bool
    archived_at: datetime | None = None
    domains: list[str]
    primary_domain: str | None
    created_at: datetime
    updated_at: datetime


_SLUG_RE = r"^[a-z0-9][a-z0-9-]{0,39}$"
_HOST_RE = r"^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?)*$"


_PREFIX_RE = r"^[A-Z][A-Z0-9]{0,7}$"

# A year: past that a window is "for good" in all but name; use 0.
MAX_COOLDOWN_HOURS = 24 * 365


class StoreCreate(BaseModel):
    slug: str = Field(pattern=_SLUG_RE)
    name: str = Field(min_length=1, max_length=120)
    # Optional qualifier shown after the name in the admin; empty means none.
    subtitle: str | None = Field(default=None, max_length=120)
    # "NB" in "NB-1042". Uppercase letters and digits, unique across stores.
    order_prefix: str = Field(min_length=1, max_length=8)
    template: str = Field(default="classic", max_length=40)
    currency: str = Field(default="BDT", min_length=3, max_length=3)
    theme: dict[str, str] = Field(default_factory=dict)
    # Repeat-order block for storefront orders, in hours; 0 means for good.
    order_cooldown_hours: int = Field(default=0, ge=0, le=MAX_COOLDOWN_HOURS)
    # How the store records production: "cooking" or "batch" (checked
    # against api.routers.stores.PRODUCTION_MODES).
    production_mode: str = Field(default="cooking", max_length=20)
    # Keeps a stock of packets (api.services.stock).
    stock_enabled: bool = False
    # The first is the primary domain. Normalised (lowercased, port dropped)
    # before validation and storage.
    domains: list[str] = Field(default_factory=list, max_length=20)
    is_active: bool = True

    @field_validator("domains")
    @classmethod
    def _domains(cls, values: list[str]) -> list[str]:
        from api.stores import normalise_host

        out: list[str] = []
        for raw in values:
            host = normalise_host(raw)
            if host is None:
                continue
            if not re.match(_HOST_RE, host) and host != "localhost":
                raise ValueError(f"Not a hostname: {raw!r}")
            if host not in out:
                out.append(host)
        return out

    @field_validator("currency")
    @classmethod
    def _currency(cls, value: str) -> str:
        return value.upper()

    @field_validator("subtitle")
    @classmethod
    def _subtitle(cls, value: str | None) -> str | None:
        value = (value or "").strip()
        return value or None

    @field_validator("order_prefix")
    @classmethod
    def _prefix(cls, value: str) -> str:
        value = value.strip().upper()
        if not re.match(_PREFIX_RE, value):
            raise ValueError("Prefix: 1-8 letters or digits, starting with a letter")
        return value

    @field_validator("theme")
    @classmethod
    def _theme(cls, value: dict[str, str]) -> dict[str, str]:
        # Room for a copy-heavy template (Bazar Story writes ~50 lines, an
        # FAQ answer up to 300 characters) plus the keys of templates the
        # store used before, which are kept for switching back.
        if len(value) > 120:
            raise ValueError("Too many theme keys")
        for k, v in value.items():
            if len(k) > 40 or len(v) > 400:
                raise ValueError("Theme entry too long")
            # Template colours (nav_color, footer_color, ...) end up in a
            # style attribute on the storefront; only "#rrggbb" gets there.
            if k.endswith("_color") and v and not re.match(r"^#[0-9a-fA-F]{6}$", v):
                raise ValueError(f"{k}: a colour like #1a9c4d")
        return value


class StoreUpdate(BaseModel):
    """Everything but the slug, which is the store's stable handle."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    # Sent as "" to clear.
    subtitle: str | None = Field(default=None, max_length=120)
    order_prefix: str | None = Field(default=None, min_length=1, max_length=8)
    template: str | None = Field(default=None, max_length=40)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    theme: dict[str, str] | None = None
    order_cooldown_hours: int | None = Field(default=None, ge=0, le=MAX_COOLDOWN_HOURS)
    production_mode: str | None = Field(default=None, max_length=20)
    stock_enabled: bool | None = None
    domains: list[str] | None = Field(default=None, max_length=20)
    is_active: bool | None = None

    _domains = field_validator("domains")(StoreCreate._domains.__func__)  # type: ignore[attr-defined]
    _prefix = field_validator("order_prefix")(StoreCreate._prefix.__func__)  # type: ignore[attr-defined]
    _theme = field_validator("theme")(StoreCreate._theme.__func__)  # type: ignore[attr-defined]
    # Subtitle: a missing key means "leave it", "" means "clear it" (the
    # validator turns "" into None; the router checks model_fields_set).
    _subtitle = field_validator("subtitle")(StoreCreate._subtitle.__func__)  # type: ignore[attr-defined]


class MembershipIn(BaseModel):
    store_id: int
    role: Literal["owner", "manager", "staff"]


class MembershipOut(BaseModel):
    store_id: int
    slug: str
    name: str
    # So the admin can say "Nature Bazar — Ecotine" where two stores share a name.
    subtitle: str | None = None
    role: str
    # May use this store's Expenses; set with PUT /users/{id}/crm.
    crm: bool = False
    # May record productions in this store; set with PUT /users/{id}/production.
    production: bool = False


class CrmAccessUpdate(BaseModel):
    """The stores where this person may use Expenses (or Production) — all
    of them among the stores they belong to. Stores left out lose it."""

    store_ids: list[int] = Field(max_length=200)


class MembershipsUpdate(BaseModel):
    """The user's complete membership list; stores left out are removed."""

    memberships: list[MembershipIn] = Field(max_length=200)

    @model_validator(mode="after")
    def _unique(self) -> "MembershipsUpdate":
        ids = [m.store_id for m in self.memberships]
        if len(ids) != len(set(ids)):
            raise ValueError("A store is listed twice")
        return self


# --- Expenses (CRM) ------------------------------------------------------------

PaymentMethod = Literal["cash", "bkash", "nagad", "bank_transfer", "card", "other"]
ExpenseStatus = Literal["pending", "approved"]


class ExpenseStatusIn(BaseModel):
    status: ExpenseStatus


class ExpenseReportIn(BaseModel):
    """The expenses ticked on the page, to be put in a PDF."""

    ids: list[int] = Field(min_length=1, max_length=5000)


class ExpenseIn(BaseModel):
    """What the Add Expense drawer sends. No date or time: the server stamps
    the moment it is saved."""

    category: str = Field(min_length=1, max_length=60)
    item: str = Field(min_length=1, max_length=200)
    amount: int = Field(gt=0, le=100_000_000)
    payment_method: PaymentMethod
    note: str | None = Field(default=None, max_length=1000)
    # Honoured for a super admin only; everyone else is always the expense's
    # own "added by".
    added_by_name: str | None = Field(default=None, max_length=120)

    @field_validator("category", "item", "note", "added_by_name")
    @classmethod
    def _strip(cls, v: str | None) -> str | None:
        return v.strip() if isinstance(v, str) else v


class ExpenseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    spent_at: datetime
    category: str
    item: str
    amount: int
    # None on the expenses a production sends.
    payment_method: str | None = None
    note: str | None = None
    added_by_name: str
    added_by_id: int | None = None
    # Who typed it: they (and the CRM admins) may edit it.
    created_by_id: int | None = None
    status: ExpenseStatus = "pending"
    approved_at: datetime | None = None
    # The production day this expense was filed by, as its date; null for an
    # expense typed by hand. Such an expense is changed only through the day.
    production_day: date | None = None
    production_part: str | None = None
    # How many proofs (receipts, screenshots) are attached, kept in Drive.
    proof_count: int = 0
    # Which ones, oldest first, so the table can show a thumbnail.
    proofs: list["ExpenseProofRef"] = []


class ExpenseProofRef(BaseModel):
    id: int
    mime_type: str


class ExpenseProofOut(BaseModel):
    """A proof attached to an expense. The file itself is fetched through
    GET /expenses/proofs/{id}/file; Drive ids never reach the browser."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    filename: str
    mime_type: str
    size: int
    created_at: datetime


class ExpenseCategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    # A Lucide icon key from the admin's picker. The list lives with the
    # icons in the frontend; here only the shape is checked, and an unknown
    # key simply shows as the plain tag.
    icon: str = Field(default="tag", pattern=r"^[a-z][a-z0-9-]{0,39}$")

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Name is empty")
        return v


class ExpenseCategoryOut(BaseModel):
    # None for the defaults, which live in code and cannot be removed.
    id: int | None = None
    name: str
    icon: str
    # One of the categories every store starts with, which cannot be removed.
    default: bool


class ExpenseAmount(BaseModel):
    label: str
    amount: int


class ExpenseSummaryOut(BaseModel):
    """The Expenses page's figures for one Dhaka day and the month it is in."""

    day: date
    day_total: int
    day_count: int
    previous_day_total: int
    # This month from the 1st to the end of today — whichever day was asked
    # for — and the same days of the month before, a fair comparison mid-month.
    month_total: int
    previous_month_total: int
    by_category: list[ExpenseAmount]


# --- Production cost (CRM) -----------------------------------------------------


def _squash(v: str | None) -> str | None:
    """Trim and collapse runs of spaces; an empty string becomes None."""
    if v is None:
        return None
    v = " ".join(v.split())
    return v or None


class ProductionShift(BaseModel):
    """A shift of a production day. Informational: pay is cooks × rate."""

    starts: time
    ends: time
    cooks: int | None = Field(default=None, ge=0, le=500)


class ProductionExtraCooks(BaseModel):
    """Cooks paid neither the male nor the female rate: so many at this rate,
    with an optional label ("Head cook")."""

    label: str | None = Field(default=None, max_length=60)
    cooks: int = Field(ge=1, le=500)
    rate: int = Field(ge=0, le=100_000)

    @field_validator("label")
    @classmethod
    def _clean(cls, v: str | None) -> str | None:
        return _squash(v)


class ProductionMaterialIn(BaseModel):
    """A bazar-list line: one of the store's items (its unit is taken from the
    item list, not from here) and what was paid for it that day. With a
    quantity and a unit price the server works out the amount; without them
    (a lump sum) the amount is required."""

    item: str = Field(min_length=1, max_length=120)
    quantity: Decimal | None = Field(default=None, gt=0, le=1_000_000, decimal_places=3)
    unit_price: int | None = Field(default=None, ge=0, le=10_000_000)
    amount: int | None = Field(default=None, ge=0, le=100_000_000)

    @field_validator("item")
    @classmethod
    def _clean(cls, v: str | None) -> str | None:
        return _squash(v)

    @model_validator(mode="after")
    def _priced(self) -> "ProductionMaterialIn":
        if not self.item:
            raise ValueError("Item is empty")
        if (self.quantity is None or self.unit_price is None) and self.amount is None:
            raise ValueError(f"{self.item}: give a quantity and unit price, or a total")
        return self


class ProductionBatchIn(BaseModel):
    product: str = Field(min_length=1, max_length=80)
    patils: int = Field(ge=1, le=1000)
    jars_per_patil: int = Field(ge=1, le=100_000)

    @field_validator("product")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = _squash(v) or ""
        if not v:
            raise ValueError("Product is empty")
        return v


class ProductionMiscIn(BaseModel):
    purpose: str = Field(min_length=1, max_length=80)
    amount: int = Field(gt=0, le=100_000_000)
    note: str | None = Field(default=None, max_length=300)

    @field_validator("purpose", "note")
    @classmethod
    def _clean(cls, v: str | None) -> str | None:
        return _squash(v)


class ProductionDayIn(BaseModel):
    """What the production drawer sends for one day. No totals: the server
    works them all out."""

    starts_at: time | None = None
    ends_at: time | None = None
    shifts: list[ProductionShift] = Field(default=[], max_length=6)
    male_cooks: int = Field(default=0, ge=0, le=500)
    male_rate: int = Field(default=0, ge=0, le=100_000)
    female_cooks: int = Field(default=0, ge=0, le=500)
    female_rate: int = Field(default=0, ge=0, le=100_000)
    extra_cooks: list[ProductionExtraCooks] = Field(default=[], max_length=10)
    gas_cost: int = Field(default=0, ge=0, le=100_000_000)
    packaging_cost: int = Field(default=0, ge=0, le=100_000_000)
    materials: list[ProductionMaterialIn] = Field(default=[], max_length=100)
    # Without jars there is no cost per jar, so at least one product is cooked.
    batches: list[ProductionBatchIn] = Field(min_length=1, max_length=30)
    misc: list[ProductionMiscIn] = Field(default=[], max_length=30)
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def _strip(cls, v: str | None) -> str | None:
        return (v.strip() or None) if isinstance(v, str) else v


class ProductionMaterialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    item: str
    quantity: float | None = None
    unit: str | None = None
    unit_price: int | None = None
    amount: int


class ProductionBatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product: str
    patils: int
    jars_per_patil: int
    jars: int


class ProductionMiscOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    purpose: str
    amount: int
    note: str | None = None


class ProductionDayOut(BaseModel):
    """A production day as saved, with the totals the server worked out."""

    model_config = ConfigDict(from_attributes=True)

    day: date
    starts_at: time | None = None
    ends_at: time | None = None
    shifts: list[ProductionShift]
    male_cooks: int
    male_rate: int
    female_cooks: int
    female_rate: int
    extra_cooks: list[ProductionExtraCooks] = []
    gas_cost: int
    packaging_cost: int
    note: str | None = None
    materials: list[ProductionMaterialOut]
    batches: list[ProductionBatchOut]
    misc: list[ProductionMiscOut]
    materials_cost: int
    labour_cost: int
    misc_cost: int
    total_cost: int
    patils: int
    jars: int
    updated_at: datetime
    # When it was sent to Expenses; set means it can no longer be changed.
    sent_at: datetime | None = None

    @computed_field
    @property
    def cost_per_jar(self) -> float:
        return round(self.total_cost / self.jars, 2) if self.jars else 0.0


class SentExpenseOut(BaseModel):
    """An expense a production sent to the Expenses page."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    item: str
    amount: int
    note: str | None = None
    status: str


class ProductionDaySummary(BaseModel):
    """One production day in the month list."""

    day: date
    # Sent to Expenses, so locked.
    sent: bool = False
    products: int
    # What was cooked, in the order entered.
    product_names: list[str] = []
    patils: int
    jars: int
    total_cost: int
    cost_per_jar: float


class ProductionProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    # A Lucide key from the admin's picker; only the shape is checked here.
    icon: str = Field(default="cooking-pot", pattern=r"^[a-z][a-z0-9-]{0,39}$")

    @field_validator("name")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = _squash(v) or ""
        if not v:
            raise ValueError("Name is empty")
        return v


class ProductionProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    icon: str


# The units a raw material can be bought in.
ProductionUnit = Literal[
    "kg", "g", "L", "ml", "pcs", "dozen", "packet", "bottle", "ream", "roll"
]


class ProductionItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    unit: ProductionUnit

    @field_validator("name")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = _squash(v) or ""
        if not v:
            raise ValueError("Name is empty")
        return v


class ProductionItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    unit: str


class ProductionSuggestions(BaseModel):
    """Purposes other costs were given before, most recent first, and what
    each raw material last cost per unit, to start a new bazar line from."""

    purposes: list[str]
    # Item name -> unit price on the latest production that priced it.
    last_prices: dict[str, int] = {}


class MemberAccessOut(BaseModel):
    """A member of the store, and what they may do on the Production or the
    Expenses page."""

    user_id: int
    name: str
    email: str
    picture_url: str | None = None
    role: str
    # "admin" (by address: always has it), "write" (given it), or null.
    level: str | None = None


class MemberAccessIn(BaseModel):
    # May this member use the page (record productions; add expenses)?
    write: bool


# --- Batch production (stores.production_mode = "batch") ---------------------


class ProductionRunCostIn(BaseModel):
    """Something bought for the whole order. A blank quantity costs nothing
    yet; a line that follows_units takes the order's units as its quantity
    whatever is sent."""

    item: str = Field(min_length=1, max_length=120)
    unit: ProductionUnit | None = None
    quantity: Decimal | None = Field(default=None, ge=0, le=100_000_000, decimal_places=3)
    unit_price: Decimal | None = Field(default=None, ge=0, le=10_000_000, decimal_places=2)
    follows_units: bool = False

    @field_validator("item")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = _squash(v) or ""
        if not v:
            raise ValueError("Item is empty")
        return v


class ProductionRunIn(BaseModel):
    """Opening a batch production, or correcting it while it is open. The
    slots are saved on their own."""

    name: str = Field(min_length=1, max_length=120)
    opened_on: date
    # The order, in packets.
    units: int = Field(ge=1, le=100_000_000)
    pieces_per_packet: int = Field(default=20, ge=1, le=10_000)
    # The raw material: so many kg bought for so much, in total.
    raw_kg: Decimal | None = Field(default=None, ge=0, le=100_000_000, decimal_places=3)
    raw_cost: int = Field(default=0, ge=0, le=1_000_000_000)
    costs: list[ProductionRunCostIn] = Field(default_factory=list, max_length=50)
    note: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, v: str) -> str:
        v = _squash(v) or ""
        if not v:
            raise ValueError("Name is empty")
        return v

    @field_validator("note")
    @classmethod
    def _clean_note(cls, v: str | None) -> str | None:
        return (v or "").strip() or None


SlotCostBasis = Literal["per_1000_pieces", "per_packet", "fixed"]


class ProductionSlotCostIn(BaseModel):
    """A cost of one delivery: a rate per 1,000 pieces or per packet, or a
    typed amount ("fixed"). A rated line with no rate costs nothing."""

    label: str = Field(min_length=1, max_length=80)
    basis: SlotCostBasis
    rate: Decimal | None = Field(default=None, ge=0, le=10_000_000, decimal_places=2)
    amount: int | None = Field(default=None, ge=0, le=1_000_000_000)

    @field_validator("label")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = _squash(v) or ""
        if not v:
            raise ValueError("Label is empty")
        return v


class ProductionSlotIn(BaseModel):
    """A delivery of finished packets, and what it cost."""

    received_on: date
    packets: int = Field(ge=1, le=100_000_000)
    costs: list[ProductionSlotCostIn] = Field(default_factory=list, max_length=30)
    note: str | None = Field(default=None, max_length=300)

    @field_validator("note")
    @classmethod
    def _clean_note(cls, v: str | None) -> str | None:
        return _squash(v)


class ProductionRunCloseIn(BaseModel):
    # The raw material actually used, in kg; a record only for now.
    raw_used_kg: Decimal | None = Field(default=None, ge=0, le=100_000_000, decimal_places=3)
    # Close while packets are still pending (super admin only).
    early: bool = False


class ProductionRunCostOut(BaseModel):
    item: str
    unit: str | None = None
    quantity: float | None = None
    unit_price: float | None = None
    follows_units: bool = False
    amount: int


class ProductionSlotCostOut(BaseModel):
    label: str
    basis: str
    rate: float | None = None
    amount: int


class ProductionSlotOut(BaseModel):
    id: int
    number: int
    received_on: date
    packets: int
    pieces: int
    note: str | None = None
    costs: list[ProductionSlotCostOut]
    total_cost: int
    updated_at: datetime
    # When its invoice was paid, and who marked it; null while still due.
    paid_at: datetime | None = None
    paid_by: str | None = None


class ProductionAdCostIn(BaseModel):
    """A day's Meta ad spend, in US dollars as the ad account bills it."""

    on_day: date
    usd: Decimal = Field(gt=0, le=1_000_000, decimal_places=2)
    # Taka to the dollar; the page offers the last rate used (130 at first).
    rate: Decimal = Field(default=Decimal(130), gt=0, le=10_000, decimal_places=2)
    note: str | None = Field(default=None, max_length=200)


class ProductionAdCostOut(BaseModel):
    id: int
    on_day: date
    usd: float
    rate: float
    amount: int
    note: str | None = None
    created_by: str | None = None


class ProductionRevenueIn(BaseModel):
    """A payment from the courier, in taka."""

    on_day: date
    amount: int = Field(ge=1, le=100_000_000)
    note: str | None = Field(default=None, max_length=200)


class ProductionRevenueOut(BaseModel):
    id: int
    on_day: date
    amount: int
    note: str | None = None
    created_by: str | None = None


class ProductionRunSummary(BaseModel):
    """A batch production in the list, with its figures."""

    id: int
    name: str
    opened_on: date
    units: int
    pieces_per_packet: int
    slots: int
    received: int
    pending: int
    materials_cost: int
    slots_cost: int
    # Meta ads, in taka; part of total_cost.
    ads_cost: int = 0
    total_cost: int
    # Total cost over the packets received so far; null before any arrive.
    cost_per_packet: float | None = None
    # What the courier has paid out, and revenue − total cost.
    revenue: int = 0
    profit: int = 0
    closed: bool = False
    closed_early: bool = False


class ProductionRunOut(ProductionRunSummary):
    """A batch production as saved, with every figure worked out here."""

    raw_kg: float | None = None
    raw_cost: int
    raw_used_kg: float | None = None
    note: str | None = None
    costs: list[ProductionRunCostOut]
    slot_list: list[ProductionSlotOut]
    pieces_received: int
    cost_per_piece: float | None = None
    closed_at: datetime | None = None
    updated_at: datetime
    ad_costs: list[ProductionAdCostOut] = []
    revenues: list[ProductionRevenueOut] = []
    # Slots' invoices: paid so far, and still due.
    slots_paid: int = 0
    slots_due: int = 0
    # The rate the next ad cost starts from: the last one used, else 130.
    ad_rate: float = 130


class ProductionRunDefaults(BaseModel):
    """What a new production, and a new slot, start from: the last ones'
    lines and prices (quantities left blank), or the built-in list."""

    pieces_per_packet: int
    costs: list[ProductionRunCostOut]
    slot_costs: list[ProductionSlotCostOut]


# --- Stock (stores.stock_enabled) --------------------------------------------


class StockOptionOut(BaseModel):
    """An option customers buy, with how many packets one of it holds: what
    the return form offers, and what History takes off per order line."""

    variant_id: int
    name: str
    stock_packets: int
    is_active: bool


class StockDayOut(BaseModel):
    day: date
    received: int
    # Positive: packets that left in orders moved to History that day.
    sent: int
    returned: int
    # Signed: admin corrections.
    adjusted: int
    closing: int


class StockEntryOut(BaseModel):
    """One movement typed or received — slots, returns, corrections. Sales
    are many and come from History, so the days show them as totals."""

    id: int
    kind: str
    on_day: date
    packets: int
    note: str | None = None
    variant_name: str | None = None
    combos: int | None = None
    run_id: int | None = None
    run_name: str | None = None
    slot_number: int | None = None
    created_by: str | None = None
    created_at: datetime


class StockWaitingOut(BaseModel):
    """One option on the orders confirmed but not yet in History: what is
    about to leave. variant_id is null for lines whose option is gone."""

    variant_id: int | None
    name: str
    stock_packets: int
    orders: int
    combos: int
    packets: int


class StockOut(BaseModel):
    on_hand: int
    month: str
    opening: int
    received: int
    sent: int
    returned: int
    adjusted: int
    closing: int
    days: list[StockDayOut]
    entries: list[StockEntryOut]
    options: list[StockOptionOut]
    # Confirmed and on the Shipping list, by option; gone once in History.
    waiting: list[StockWaitingOut] = []
    waiting_packets: int = 0


class StockReturnIn(BaseModel):
    """So many of one option came back from the courier."""

    variant_id: int
    combos: int = Field(ge=1, le=100_000)
    # Today when left out; only a production admin may name another day.
    on_day: date | None = None
    note: str | None = Field(default=None, max_length=300)


class StockAdjustIn(BaseModel):
    """A correction: + packets found or recounted, − damaged, given away."""

    packets: int = Field(ge=-1_000_000, le=1_000_000)
    on_day: date | None = None
    note: str = Field(min_length=1, max_length=300)

    @field_validator("packets")
    @classmethod
    def _not_zero(cls, value: int) -> int:
        if value == 0:
            raise ValueError("A correction must change the stock")
        return value

    @field_validator("note")
    @classmethod
    def _reason(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Say why the stock is corrected")
        return value


class StockSyncOut(BaseModel):
    slots_added: int
    slots_updated: int
    sales_added: int
    sales_updated: int
    sales_removed: int
    unsized_orders: int
    on_hand: int
