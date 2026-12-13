"""Stores: the public read a storefront needs, the signed-in user's own store
list, the platform admin's CRUD, and whether a store's domains actually serve.

Five routers, five gates. `router` (/storefront) and `check_router`
(/store-check) are public. `me_router` (/me) needs a signed-in, approved user.
`admin_router` (/stores) is super admin only: creating and editing stores is
the platform's business, no store role reaches it. `health_router` (/stores)
is the one read a store's own staff share with a super admin, so it carries
its own membership gate instead."""
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api import stores, tenancy
from api.auth import get_current_user, require_super_admin
from api.config import settings
from api.db import get_session
from api.models import Store, StoreDomain, User
from api.schemas import (
    DomainHealthOut,
    StoreAccessOut,
    StoreCheckOut,
    StoreCheckStore,
    StoreConfigOut,
    StoreCreate,
    StoreDirectoryEntry,
    StoreHealthOut,
    StoreOut,
    StoreUpdate,
)
from api.media import describe as describe_image
from api.routers import production
from api.services import domain_health, gdrive

log = logging.getLogger(__name__)

router = APIRouter(prefix="/storefront", tags=["Storefront"])
# No prefix: the domain check has to sit at the same path on every storefront
# hostname, which is what api.services.domain_health fetches.
check_router = APIRouter(tags=["Storefront"])
me_router = APIRouter(prefix="/me", tags=["Me"])
admin_router = APIRouter(
    prefix="/stores", tags=["Stores"], dependencies=[Depends(require_super_admin)]
)
health_router = APIRouter(prefix="/stores", tags=["Stores"])

# The templates the web app knows. Mirrored here so a store can never be
# saved pointing at a component set that does not exist. Keep in step with
# frontend/src/templates/index.ts.
TEMPLATES = ("classic", "campaign", "campaign2", "campaign3", "spotlight", "story")

# How a store records production (api.routers.production for "cooking",
# api.routers.production_runs for "batch"). Keep in step with
# frontend/src/components/admin/production/modes.ts.
PRODUCTION_MODES = ("cooking", "batch")


# --- public ------------------------------------------------------------------


@router.get("/config", response_model=StoreConfigOut)
async def storefront_config(
    store: stores.StoreConfig = Depends(stores.current_store),
    session: AsyncSession = Depends(get_session),
) -> StoreConfigOut:
    """The store resolved from this request's hostname (404 when none)."""
    return StoreConfigOut(
        id=store.id,
        slug=store.slug,
        name=store.name,
        template=store.template,
        currency=store.currency,
        theme=store.theme,
        content=store.content,
        content_srcset=_content_srcset(store.content),
        host=store.host,
        domains=list(store.domains),
        meta_pixel_id=(await stores.load_integrations(session, store.id) or stores.Integrations(
            store_id=store.id, order_prefix=store.order_prefix, meta=stores.MetaConfig(), pathao=stores.PathaoConfig()
        )).meta.pixel_id,
        order_prefix=store.order_prefix,
        order_cooldown_hours=store.order_cooldown_hours,
    )


@check_router.get("/store-check", response_model=StoreCheckOut)
async def store_check(
    request: Request, session: AsyncSession = Depends(get_session)
) -> StoreCheckOut:
    """Which store, if any, this hostname reaches — and that it reaches *us*.

    The admin's domain check fetches this over the public internet on each of
    a store's own domains, so it has to answer two questions a bare 200 never
    could: is this platform serving here at all (`platform`), and which store
    did the hostname resolve to (`store`). Draft stores answer as well, with
    `active: false`: the domain is fine, there is simply nothing to sell yet.

    Public, and deliberately thin: a hostname's own slug and name are already
    on every page it serves, and an unmapped hostname learns only `null`.
    """
    found = await stores.resolve_host_any(session, stores.requested_host(request))
    if found is None:
        return StoreCheckOut(platform=domain_health.PLATFORM, store=None)
    store, is_active = found
    return StoreCheckOut(
        platform=domain_health.PLATFORM,
        store=StoreCheckStore(
            id=store.id, slug=store.slug, name=store.name, active=is_active
        ),
    )


def _content_srcset(content: dict[str, str]) -> dict[str, str]:
    """srcset for each of the store's own pictures that has resized copies.
    Template defaults ("/campaign.jpg") are not media and are skipped."""
    out: dict[str, str] = {}
    for key, url in content.items():
        if not url.startswith("/media/"):
            continue
        info = describe_image(url.removeprefix("/media/"))
        if info and info.srcset:
            out[key] = info.srcset
    return out


@router.get("/directory", response_model=list[StoreDirectoryEntry])
async def storefront_directory(
    session: AsyncSession = Depends(get_session),
) -> list[StoreDirectoryEntry]:
    """Every active store and its domains. Development only: it is what the
    "no store at this address" page lists so the seeded stores are one click
    away. Empty in production, where a wrong hostname should learn nothing."""
    if not settings.dev_store_fallback:
        return []
    rows = await session.scalars(
        select(Store).where(Store.is_active.is_(True)).order_by(Store.id)
    )
    return [
        StoreDirectoryEntry(
            slug=s.slug, name=s.name, domains=[d.host for d in s.domains]
        )
        for s in rows
    ]


# --- me ----------------------------------------------------------------------


@me_router.get("/stores", response_model=list[StoreAccessOut])
async def my_stores(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[StoreAccessOut]:
    """The stores this user may open — what the admin's store switcher lists.
    Empty for an approved user with no memberships, who then sees only the
    waiting page."""
    return [
        StoreAccessOut(
            store_id=a.store_id,
            slug=a.slug,
            name=a.name,
            subtitle=a.subtitle,
            role=a.role,
            template=a.template,
            production_mode=a.production_mode,
            stock_enabled=a.stock_enabled,
            crm=a.crm,
            production=a.production,
            production_send=a.production_send,
        )
        for a in await tenancy.accessible_stores(session, user)
    ]


# --- platform admin ----------------------------------------------------------


def _out(store: Store) -> StoreOut:
    domains = [d.host for d in store.domains]
    primary = next((d.host for d in store.domains if d.is_primary), None)
    return StoreOut(
        id=store.id,
        slug=store.slug,
        name=store.name,
        subtitle=store.subtitle,
        template=store.template,
        currency=store.currency,
        order_prefix=store.order_prefix,
        theme=store.theme or {},
        order_cooldown_hours=store.order_cooldown_hours,
        production_mode=store.production_mode,
        stock_enabled=store.stock_enabled,
        is_active=store.is_active,
        archived_at=store.archived_at,
        domains=domains,
        primary_domain=primary or (domains[0] if domains else None),
        created_at=store.created_at,
        updated_at=store.updated_at,
    )


async def _get_or_404(session: AsyncSession, store_id: int) -> Store:
    store = await session.get(Store, store_id)
    if store is None:
        raise HTTPException(status_code=404, detail="Store not found")
    return store


async def _reload(session: AsyncSession, store_id: int) -> Store:
    session.expire_all()
    return await _get_or_404(session, store_id)


async def _check_prefix(session: AsyncSession, prefix: str, own_id: int | None) -> None:
    """Order numbers must name one store: refuse a prefix another store has."""
    taken = await session.scalar(
        select(Store.name).where(Store.order_prefix == prefix, Store.id != (own_id or 0))
    )
    if taken:
        raise HTTPException(
            status_code=409, detail=f"Order prefix {prefix} is already used by {taken}"
        )


def _check_production_mode(mode: str) -> None:
    if mode not in PRODUCTION_MODES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown production mode {mode!r}; one of {', '.join(PRODUCTION_MODES)}",
        )


def _check_template(name: str) -> None:
    if name not in TEMPLATES:
        raise HTTPException(
            status_code=400, detail=f"Unknown template {name!r}; one of {', '.join(TEMPLATES)}"
        )


async def _set_domains(session: AsyncSession, store: Store, hosts: list[str]) -> None:
    """Make the store's domains exactly `hosts`, the first being primary. A
    hostname another store owns is refused: two stores cannot answer on one
    address."""
    taken = await session.execute(
        select(StoreDomain.host, StoreDomain.store_id).where(
            StoreDomain.host.in_(hosts), StoreDomain.store_id != store.id
        )
    )
    clash = [row.host for row in taken]
    if clash:
        raise HTTPException(
            status_code=409, detail=f"Already used by another store: {', '.join(clash)}"
        )
    existing = {
        d.host: d
        for d in (
            await session.scalars(
                select(StoreDomain).where(StoreDomain.store_id == store.id)
            )
        ).all()
    }
    for host, row in existing.items():
        if host not in hosts:
            await session.delete(row)
        else:
            row.is_primary = False
    await session.flush()
    for i, host in enumerate(hosts):
        row = existing.get(host)
        if row is None:
            row = StoreDomain(store_id=store.id, host=host)
            session.add(row)
        row.is_primary = i == 0
    await session.flush()


@admin_router.get("", response_model=list[StoreOut])
async def list_stores(session: AsyncSession = Depends(get_session)) -> list[StoreOut]:
    rows = await session.scalars(select(Store).order_by(Store.id))
    return [_out(s) for s in rows]


@admin_router.get("/templates", response_model=list[str])
async def list_templates() -> list[str]:
    return list(TEMPLATES)


@admin_router.post("", response_model=StoreOut, status_code=201)
async def create_store(
    payload: StoreCreate, session: AsyncSession = Depends(get_session)
) -> StoreOut:
    _check_template(payload.template)
    _check_production_mode(payload.production_mode)
    if await session.scalar(select(Store.id).where(Store.slug == payload.slug)):
        raise HTTPException(status_code=409, detail="Slug already in use")
    await _check_prefix(session, payload.order_prefix, None)
    store = Store(
        slug=payload.slug,
        name=payload.name,
        subtitle=payload.subtitle,
        order_prefix=payload.order_prefix,
        template=payload.template,
        currency=payload.currency,
        theme=payload.theme,
        order_cooldown_hours=payload.order_cooldown_hours,
        production_mode=payload.production_mode,
        stock_enabled=payload.stock_enabled,
        is_active=payload.is_active,
        domains=[],
    )
    session.add(store)
    await session.flush()
    production.seed_items(session, store.id)
    await _set_domains(session, store, payload.domains)
    await session.commit()
    stores.invalidate()
    await _drive_folder(session, store.id)
    return _out(await _reload(session, store.id))


async def _drive_folder(session: AsyncSession, store_id: int, *, rename: bool = False) -> None:
    """Make (or, after a rename, retitle) the store's folder in Google Drive.
    Best effort: a store is never held up by Drive — not connected, or
    unreachable, the folder is simply made on the store's first upload."""
    store = await session.get(Store, store_id)
    if store is None:
        return
    try:
        if await gdrive.connection(session) is None:
            return
        folder = await gdrive.store_folder(session, store)
        if rename:
            await gdrive.rename(session, folder, gdrive.store_folder_name(store))
    except gdrive.DriveError as err:
        log.warning("Drive: no folder for store %s yet: %s", store_id, err.message)


@admin_router.patch("/{store_id}", response_model=StoreOut)
async def update_store(
    store_id: int, payload: StoreUpdate, session: AsyncSession = Depends(get_session)
) -> StoreOut:
    store = await _get_or_404(session, store_id)
    title_before = (store.name, store.subtitle)
    if payload.name is not None:
        store.name = payload.name
    if "subtitle" in payload.model_fields_set:
        store.subtitle = payload.subtitle
    if payload.order_prefix is not None and payload.order_prefix != store.order_prefix:
        await _check_prefix(session, payload.order_prefix, store.id)
        store.order_prefix = payload.order_prefix
    if payload.template is not None:
        _check_template(payload.template)
        store.template = payload.template
    if payload.currency is not None:
        store.currency = payload.currency.upper()
    if payload.theme is not None:
        store.theme = payload.theme
    if payload.order_cooldown_hours is not None:
        store.order_cooldown_hours = payload.order_cooldown_hours
    if payload.production_mode is not None:
        _check_production_mode(payload.production_mode)
        store.production_mode = payload.production_mode
    if payload.stock_enabled is not None:
        store.stock_enabled = payload.stock_enabled
    if payload.is_active is not None:
        if payload.is_active and store.archived_at is not None:
            raise HTTPException(
                status_code=409, detail="Store is archived; restore it before activating"
            )
        store.is_active = payload.is_active
    if payload.domains is not None:
        await _set_domains(session, store, payload.domains)
    retitled = (store.name, store.subtitle) != title_before
    await session.commit()
    stores.invalidate()
    if retitled:
        await _drive_folder(session, store_id, rename=True)
    return _out(await _reload(session, store_id))


@admin_router.post("/{store_id}/archive", response_model=StoreOut)
async def archive_store(
    store_id: int, session: AsyncSession = Depends(get_session)
) -> StoreOut:
    """Retire a store without deleting anything. Only an inactive store can be
    archived, so it has already stopped selling and dropped out of every
    storefront and staff path; archiving also takes it out of the admin's
    lists. Its domains stay attached so a restore brings it back whole."""
    store = await _get_or_404(session, store_id)
    if store.is_active:
        raise HTTPException(
            status_code=409, detail="Deactivate the store before archiving it"
        )
    if store.archived_at is None:
        store.archived_at = datetime.now(timezone.utc)
        await session.commit()
        stores.invalidate()
    return _out(await _reload(session, store_id))


@admin_router.post("/{store_id}/restore", response_model=StoreOut)
async def restore_store(
    store_id: int, session: AsyncSession = Depends(get_session)
) -> StoreOut:
    """Undo an archive. The store comes back inactive; turning it on is a
    separate, deliberate step."""
    store = await _get_or_404(session, store_id)
    if store.archived_at is not None:
        store.archived_at = None
        await session.commit()
        stores.invalidate()
    return _out(await _reload(session, store_id))


# --- domain health -----------------------------------------------------------
#
# On its own router because it is the one store read a super admin and the
# store's own staff share: `admin_router` would refuse a store owner, and
# `admin_store` (X-Admin-Store) names the store in a header, while this one
# has it in the path — the Stores list asks about stores it is not "in".


async def _health_store(
    store_id: int,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> Store:
    """The store to check: 404 unknown, 403 for a user with no claim on it."""
    store = await _get_or_404(session, store_id)
    if not tenancy.is_super_admin(user):
        if await tenancy.membership_role(session, user.id, store_id) is None:
            raise HTTPException(status_code=403, detail="Not a member of this store")
    return store


@health_router.get("/{store_id}/health", response_model=StoreHealthOut)
async def store_health(
    refresh: bool = False,
    store: Store = Depends(_health_store),
) -> StoreHealthOut:
    """Whether this store's domains really serve it, right now.

    Separate from `is_active`, which is only what our own row says: a domain
    can point at the old host, at another store, or have an expired
    certificate while the store is perfectly Active here. Answers are cached
    for a minute (`?refresh=true` to force one), and only the store's own
    hostnames are ever fetched.
    """
    # Store.domains is ordered primary first by the relationship itself.
    domains = [(d.host, bool(d.is_primary)) for d in store.domains]
    results = await domain_health.check(
        store.id, store.is_active, domains, refresh=refresh
    )
    return StoreHealthOut(
        store_id=store.id,
        is_active=store.is_active,
        domains=[
            DomainHealthOut(
                host=r.host,
                is_primary=r.is_primary,
                resolved=r.resolved,
                resolved_store_id=r.resolved_store_id,
                status=r.status,
                detail=r.detail,
                http_status=r.http_status,
                reached_store_slug=r.reached_store_slug,
            )
            for r in results
        ],
    )
