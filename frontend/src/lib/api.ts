import { request, requestBlob, requestForm, requestVoid } from "@/lib/http";
import { COURIER_LABELS } from "@/lib/orders";
import type {
  CourierName,
  FraudCheck,
  Order,
  OrderItem,
  OrderSource,
  OrderStatus,
  OrderTag,
  PathaoConfidence,
  PathaoLocation,
} from "@/lib/orders";
import type { Product, Variant } from "@/lib/products";
import type { StoreAccess } from "@/lib/admin-store";
import type { Membership, StoreRole, TeamMember, UserRole, UserStatus } from "@/lib/team";

// Same-origin "/api/*" is proxied by Next.js to the FastAPI service
// (see next.config.ts), so no CORS and only one exposed port.

type ApiOrder = {
  id: number;
  order_no: string;
  customer_name: string;
  phone: string;
  address: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  status: OrderStatus;
  comment: string;
  created_at: string;
  updated_at: string;
  source: OrderSource;
  printed: boolean;
  courier: boolean;
  assigned_to: number | null;
  assigned_to_name: string | null;
  assigned_to_nickname: string | null;
  assigned_at: string | null;
  claim_active: boolean;
  handled_by_name: string | null;
  handled_by_nickname: string | null;
  confirmed_by_name?: string | null;
  confirmed_by_nickname?: string | null;
  previous_orders?: number;
  auto_captured: boolean;
  courier_provider?: CourierName | null;
  courier_consignment_id: string | null;
  courier_status: string | null;
  courier_delivery_fee: number | null;
  courier_sent_at: string | null;
  courier_tracking_url: string | null;
  previous_courier_provider?: CourierName | null;
  previous_consignment_id?: string | null;
  previous_tracking_url?: string | null;
  pathao_city_id?: number | null;
  pathao_zone_id?: number | null;
  pathao_area_id?: number | null;
  pathao_address_confidence?: PathaoConfidence | null;
  tags: {
    id: number;
    label: string;
    created_by_name: string | null;
    created_by_nickname: string | null;
  }[];
  items: ApiOrderItem[];
  fraud_check: ApiFraudCheck | null;
};

type ApiFraudCheck = {
  id: number;
  checked_at: string;
  total: number;
  success: number;
  cancel: number;
  success_rate: string | number | null;
  couriers: {
    name: string;
    logo: string | null;
    total: number;
    success: number;
    cancel: number;
    success_rate: number | null;
  }[];
  reports: {
    id: string;
    name: string | null;
    details: string | null;
    created_at: string | null;
    courier_name: string | null;
    courier_logo: string | null;
  }[];
  error: string | null;
};

function mapFraud(f: ApiFraudCheck | null | undefined): FraudCheck | null {
  if (!f) return null;
  return {
    id: f.id,
    checkedAt: f.checked_at,
    total: f.total,
    success: f.success,
    cancel: f.cancel,
    successRate: f.success_rate == null ? null : Number(f.success_rate),
    couriers: (f.couriers ?? []).map((c) => ({
      name: c.name,
      logo: c.logo ?? null,
      total: c.total,
      success: c.success,
      cancel: c.cancel,
      successRate: c.success_rate,
    })),
    reports: (f.reports ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      details: r.details,
      createdAt: r.created_at,
      courierName: r.courier_name,
      courierLogo: r.courier_logo,
    })),
    error: f.error,
  };
}

type ApiOrderItem = {
  id: number;
  product_id: number | null;
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
};

export type OrderListResponse = {
  items: Order[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
};

export type OrderStats = {
  total: number;
  in_progress: number;
  confirmed: number;
  cancelled: number;
  revenue: number;
  incomplete: number;
};

export type OrderListParams = {
  page?: number;
  pageSize?: number;
  status?: OrderStatus[];
  /** How the order arrived: website, a recovered incomplete form, or manual. */
  source?: OrderSource[];
  /** Delivery column values: "not_sent", "pending" or "status:<courier text>". */
  delivery?: string[];
  /** Which courier the parcel is booked with; "none" for not sent yet. */
  courierProvider?: (CourierName | "none")[];
  dateFrom?: string;
  dateTo?: string;
  q?: string;
  sort?: string;
};

function mapOrder(order: ApiOrder): Order {
  return {
    id: order.id,
    orderNo: order.order_no,
    customerName: order.customer_name,
    phone: order.phone,
    address: order.address,
    product: order.product_name,
    quantity: order.quantity,
    unitPrice: order.unit_price,
    total: order.total_amount,
    status: order.status,
    comment: order.comment,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    source: order.source,
    printed: order.printed,
    courier: order.courier,
    assignedToId: order.assigned_to,
    assignedToName: order.assigned_to_name,
    assignedToNickname: order.assigned_to_nickname,
    assignedAt: order.assigned_at,
    claimActive: order.claim_active,
    staffName: order.handled_by_name,
    staffNickname: order.handled_by_nickname,
    confirmedByName: order.confirmed_by_name ?? null,
    confirmedByNickname: order.confirmed_by_nickname ?? null,
    previousOrders: order.previous_orders ?? 0,
    autoCaptured: order.auto_captured,
    courierProvider: order.courier_consignment_id
      ? (order.courier_provider ?? "pathao")
      : null,
    courierConsignmentId: order.courier_consignment_id ?? null,
    courierStatus: order.courier_status ?? null,
    courierDeliveryFee: order.courier_delivery_fee ?? null,
    courierSentAt: order.courier_sent_at ?? null,
    courierTrackingUrl: order.courier_tracking_url ?? null,
    previousCourier: order.previous_consignment_id
      ? {
          provider: order.previous_courier_provider ?? "pathao",
          consignmentId: order.previous_consignment_id,
          trackingUrl: order.previous_tracking_url ?? null,
        }
      : null,
    pathaoLocation: {
      cityId: order.pathao_city_id ?? null,
      zoneId: order.pathao_zone_id ?? null,
      areaId: order.pathao_area_id ?? null,
    },
    pathaoAddressConfidence: order.pathao_address_confidence ?? null,
    fraud: mapFraud(order.fraud_check),
    items: (order.items ?? []).map(
      (item): OrderItem => ({
        id: item.id,
        productId: item.product_id,
        productName: item.product_name,
        unitPrice: item.unit_price,
        quantity: item.quantity,
        lineTotal: item.line_total,
      })
    ),
    tags: order.tags.map(
      (tag): OrderTag => ({
        id: tag.id,
        label: tag.label,
        createdByName: tag.created_by_name,
        createdByNickname: tag.created_by_nickname,
      })
    ),
  };
}

export async function getOrderCounts(): Promise<Record<OrderStatus, number>> {
  const data = await request<{ counts: Record<string, number> }>(
    "/api/orders/counts"
  );
  return data.counts as Record<OrderStatus, number>;
}

/** The courier status texts the store's booked orders carry, within `status`. */
export async function listDeliveryStatuses(status: OrderStatus[]): Promise<string[]> {
  const search = new URLSearchParams();
  for (const s of status) search.append("status", s);
  return request<string[]>(`/api/orders/delivery-statuses?${search}`);
}

export async function listOrders(
  params: OrderListParams
): Promise<OrderListResponse> {
  const search = new URLSearchParams();
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("page_size", String(params.pageSize));
  for (const status of params.status ?? []) search.append("status", status);
  for (const source of params.source ?? []) search.append("source", source);
  for (const value of params.delivery ?? []) search.append("delivery", value);
  for (const value of params.courierProvider ?? []) search.append("courier_provider", value);
  if (params.dateFrom) search.set("date_from", params.dateFrom);
  if (params.dateTo) search.set("date_to", params.dateTo);
  if (params.q) search.set("q", params.q);
  if (params.sort) search.set("sort", params.sort);

  const data = await request<{
    items: ApiOrder[];
    total: number;
    page: number;
    page_size: number;
    pages: number;
  }>(`/api/orders?${search.toString()}`);

  return {
    items: data.items.map(mapOrder),
    total: data.total,
    page: data.page,
    pageSize: data.page_size,
    pages: data.pages,
  };
}

export async function updateOrder(
  id: number,
  patch: {
    status?: OrderStatus;
    comment?: string;
    customerName?: string;
    phone?: string;
    address?: string;
    printed?: boolean;
    courier?: boolean;
    /** Replaces the delivery location outright; leave out to keep it. */
    pathaoLocation?: PathaoLocation;
    /** New unit prices per line (itemId 0: an order without line items)
     *  and a discount off their sum; the server works out the total. */
    pricing?: { lines: { itemId: number; unitPrice: number }[]; discount: number };
  }
): Promise<Order> {
  const order = await request<ApiOrder>(`/api/orders/${id}`, {
    method: "PATCH",
    body: JSON.stringify({
      status: patch.status,
      comment: patch.comment,
      customer_name: patch.customerName,
      phone: patch.phone,
      address: patch.address,
      printed: patch.printed,
      courier: patch.courier,
      pathao_location: patch.pathaoLocation
        ? locationBody(patch.pathaoLocation)
        : undefined,
      pricing: patch.pricing
        ? {
            lines: patch.pricing.lines.map((l) => ({
              item_id: l.itemId,
              unit_price: l.unitPrice,
            })),
            discount: patch.pricing.discount,
          }
        : undefined,
    }),
  });
  return mapOrder(order);
}

export type BulkSkipped = { orderId: number; orderNo: string; reason: string };

/** One change on many orders. Orders someone else holds come back skipped. */
export async function bulkUpdateOrders(
  ids: number[],
  patch: { status?: OrderStatus; printed?: boolean; courier?: boolean }
): Promise<{ updated: Order[]; skipped: BulkSkipped[] }> {
  const data = await request<{
    updated: ApiOrder[];
    skipped: { order_id: number; order_no: string; reason: string }[];
  }>("/api/orders/bulk", {
    method: "POST",
    body: JSON.stringify({
      order_ids: ids,
      status: patch.status,
      printed: patch.printed,
      courier: patch.courier,
    }),
  });
  return {
    updated: data.updated.map(mapOrder),
    skipped: data.skipped.map((s) => ({
      orderId: s.order_id,
      orderNo: s.order_no,
      reason: s.reason,
    })),
  };
}

export type CourierFailure = { orderId: number; orderNo: string; error: string };
export type CourierResult = { orders: Order[]; failed: CourierFailure[] };

type ApiCourierResult = {
  orders: ApiOrder[];
  failed: { order_id: number; order_no: string; error: string }[];
};

function mapCourierResult(data: ApiCourierResult): CourierResult {
  return {
    orders: data.orders.map(mapOrder),
    failed: data.failed.map((f) => ({
      orderId: f.order_id,
      orderNo: f.order_no,
      error: f.error,
    })),
  };
}

/**
 * How many orders go in one courier request. Must not exceed the API's own
 * COURIER_BATCH_LIMIT, which rejects anything larger.
 *
 * The server talks to the courier one order at a time — only the per-order
 * endpoint returns a consignment id, and we need that to track and print the
 * parcel — so a batch's wall time grows with its length: each order is a
 * courier call plus a 1s pause, and Carrybee can take several seconds a call.
 * Eight keeps a batch well inside the proxy timeouts (next.config.ts
 * proxyTimeout, Cloudflare's 100s); twenty ran past Next's old 30s default and
 * came back as a bare 500 with half the batch already booked.
 */
const COURIER_BATCH = 8;

/**
 * Where a batched courier call has got to. The server answers per batch, so
 * `done` moves in steps of COURIER_BATCH; `inFlight` is the batch now with
 * the courier, which the progress bar eases across while it waits.
 */
export type CourierProgress = { done: number; inFlight: number; total: number };

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

/**
 * Run a courier call in batches, back to back, merging the results.
 *
 * Each batch the server accepts is committed order by order, so work already
 * done survives a later batch failing: once anything has come back we return
 * the partial result and report the rest as failures rather than throwing away
 * the successes. A first-batch failure still throws, so a small selection
 * behaves exactly as a single request would.
 */
async function courierBatched(
  path: string,
  ids: number[],
  courier: CourierName,
  label: string,
  onProgress?: (progress: CourierProgress) => void,
  rebook = false
): Promise<CourierResult> {
  const merged: CourierResult = { orders: [], failed: [] };
  const batches = chunk(ids, COURIER_BATCH);
  let done = 0;

  for (const [index, batch] of batches.entries()) {
    onProgress?.({ done, inFlight: batch.length, total: ids.length });
    try {
      const result = mapCourierResult(
        await request<ApiCourierResult>(path, {
          method: "POST",
          body: JSON.stringify({ order_ids: batch, courier, rebook }),
        })
      );
      merged.orders.push(...result.orders);
      merged.failed.push(...result.failed);
      done += batch.length;
    } catch (err) {
      if (index === 0) throw err;
      // Some of this batch may already be booked, so the reason says "check"
      // rather than claiming they were not sent. Re-sending is safe either
      // way: the API refuses an order that already has a consignment.
      const reason = err instanceof Error ? err.message : "Request failed";
      for (const id of batches.slice(index).flat()) {
        merged.failed.push({
          orderId: id,
          orderNo: `#${id}`,
          error: `Not completed — ${reason}. Check ${label} before retrying.`,
        });
      }
      break;
    }
  }
  onProgress?.({ done: ids.length, inFlight: 0, total: ids.length });
  return merged;
}

function locationBody(location: PathaoLocation) {
  return {
    city_id: location.cityId,
    zone_id: location.zoneId,
    area_id: location.areaId,
  };
}

/** One of Pathao's cities, zones or areas. */
export type PathaoPlace = { id: number; name: string };

/**
 * Pathao's geography is the same for every store and changes rarely, so each
 * list is fetched once per page load and shared by every picker on it. A
 * failed fetch is not kept: the next picker asks again.
 */
const placeCache = new Map<string, Promise<PathaoPlace[]>>();

function places(path: string): Promise<PathaoPlace[]> {
  const cached = placeCache.get(path);
  if (cached) return cached;
  const pending = request<PathaoPlace[]>(path).catch((err) => {
    placeCache.delete(path);
    throw err;
  });
  placeCache.set(path, pending);
  return pending;
}

/** Answers 503 (ApiError) when the store has no Pathao credentials. */
export function listPathaoCities(): Promise<PathaoPlace[]> {
  return places("/api/orders/pathao/cities");
}

export function listPathaoZones(cityId: number): Promise<PathaoPlace[]> {
  return places(`/api/orders/pathao/cities/${cityId}/zones`);
}

export function listPathaoAreas(zoneId: number): Promise<PathaoPlace[]> {
  return places(`/api/orders/pathao/zones/${zoneId}/areas`);
}

export type AddressParse = {
  /** false for "Pathao could not place it" and for any failure alike. */
  matched: boolean;
  cityId: number | null;
  cityName: string | null;
  zoneId: number | null;
  zoneName: string | null;
  areaId: number | null;
  areaName: string | null;
  confidence: "high" | "medium" | "low";
};

type ApiAddressParse = {
  matched: boolean;
  city_id: number | null;
  city_name: string | null;
  zone_id: number | null;
  zone_name: string | null;
  area_id: number | null;
  area_name: string | null;
  confidence: "high" | "medium" | "low";
};

/**
 * Ask Pathao where a typed address is. Never throws for a miss: the server
 * answers matched=false whenever it has nothing, and the form leaves the
 * dropdowns to staff. Only a store without Pathao gets an error (503).
 */
export async function parseAddress(address: string): Promise<AddressParse> {
  const r = await request<ApiAddressParse>("/api/orders/pathao/parse-address", {
    method: "POST",
    body: JSON.stringify({ address }),
  });
  return {
    matched: r.matched,
    cityId: r.city_id,
    cityName: r.city_name,
    zoneId: r.zone_id,
    zoneName: r.zone_name,
    areaId: r.area_id,
    areaName: r.area_name,
    confidence: r.confidence,
  };
}

/**
 * Parse an existing order's saved address and store the answer on it. Only
 * fills a blank location; an order already decided comes back unchanged.
 */
export async function parseOrderAddress(orderId: number): Promise<Order> {
  return mapOrder(
    await request<ApiOrder>(`/api/orders/${orderId}/pathao/parse-address`, {
      method: "POST",
    })
  );
}

/** A courier the store can book with right now (switched on and set up). */
export type CourierOption = { name: CourierName; label: string; sandbox: boolean };

/** The couriers switched on in this store's Settings, Pathao first. */
export async function listCouriers(): Promise<CourierOption[]> {
  return request<CourierOption[]>("/api/orders/couriers");
}

/** Book each order with the courier. Successes carry the consignment id. */
export async function sendToCourier(
  ids: number[],
  courier: CourierName,
  onProgress?: (progress: CourierProgress) => void,
  /** Move orders booked with the other courier onto this one. */
  rebook = false
): Promise<CourierResult> {
  return courierBatched(
    "/api/orders/courier/send",
    ids,
    courier,
    COURIER_LABELS[courier],
    onProgress,
    rebook
  );
}

/** Pull the latest delivery status for booked orders, each from its own courier. */
export async function refreshCourier(ids: number[]): Promise<CourierResult> {
  return courierBatched("/api/orders/courier/refresh", ids, "pathao", "the courier");
}

export type CourierSyncStatus =
  | "running"
  | "stopping"
  | "done"
  | "stopped"
  | "failed"
  | "interrupted";

export type CourierSyncRun = {
  id: number;
  courier: CourierName;
  status: CourierSyncStatus;
  total: number;
  checked: number;
  changed: number;
  delivered: number;
  failed: number;
  failures: { orderId: number; orderNo: string; consignmentId: string; error: string }[];
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
};

type ApiCourierSyncRun = {
  id: number;
  courier: CourierName;
  status: CourierSyncStatus;
  total: number;
  checked: number;
  changed: number;
  delivered: number;
  failed: number;
  failures: { order_id: number; order_no: string; consignment_id: string; error: string }[];
  error: string | null;
  started_at: string;
  finished_at: string | null;
};

function mapSyncRun(run: ApiCourierSyncRun | null): CourierSyncRun | null {
  if (!run) return null;
  return {
    id: run.id,
    courier: run.courier,
    status: run.status,
    total: run.total,
    checked: run.checked,
    changed: run.changed,
    delivered: run.delivered,
    failed: run.failed,
    failures: run.failures.map((f) => ({
      orderId: f.order_id,
      orderNo: f.order_no,
      consignmentId: f.consignment_id,
      error: f.error,
    })),
    error: run.error,
    startedAt: run.started_at,
    finishedAt: run.finished_at,
  };
}

/** The store's latest full sync with this courier (running or finished), if any. */
export async function getCourierFullSync(courier: CourierName): Promise<CourierSyncRun | null> {
  return mapSyncRun(
    await request<ApiCourierSyncRun | null>(`/api/orders/courier/${courier}/sync-all`)
  );
}

/** Start a full sync with the courier; returns the running one if already going. */
export async function startCourierFullSync(courier: CourierName): Promise<CourierSyncRun> {
  return mapSyncRun(
    await request<ApiCourierSyncRun>(`/api/orders/courier/${courier}/sync-all`, {
      method: "POST",
    })
  )!;
}

export async function stopCourierFullSync(courier: CourierName): Promise<CourierSyncRun | null> {
  return mapSyncRun(
    await request<ApiCourierSyncRun | null>(`/api/orders/courier/${courier}/sync-all/stop`, {
      method: "POST",
    })
  );
}

/** Take an order (open its modal). 409 means someone else is on it. */
export async function claimOrder(id: number): Promise<Order> {
  return mapOrder(
    await request<ApiOrder>(`/api/orders/${id}/claim`, { method: "POST" })
  );
}

export type Claim = {
  id: number;
  assignedToId: number;
  assignedToName: string | null;
  assignedToNickname: string | null;
  assignedAt: string;
};

/** Who holds which order right now — small enough to poll every few seconds. */
export async function listClaims(): Promise<{ ttlSeconds: number; claims: Claim[] }> {
  const data = await request<{
    ttl_seconds: number;
    claims: {
      id: number;
      assigned_to: number;
      assigned_to_name: string | null;
      assigned_to_nickname: string | null;
      assigned_at: string;
    }[];
  }>("/api/orders/claims");
  return {
    ttlSeconds: data.ttl_seconds,
    claims: data.claims.map((c) => ({
      id: c.id,
      assignedToId: c.assigned_to,
      assignedToName: c.assigned_to_name,
      assignedToNickname: c.assigned_to_nickname,
      assignedAt: c.assigned_at,
    })),
  };
}

/** Release on the way out of the page; keepalive survives the tab closing. */
export function releaseOrderOnLeave(id: number): void {
  try {
    void fetch(`/api/orders/${id}/release`, { method: "POST", keepalive: true });
  } catch {
    // The claim expires on its own after CLAIM_TTL_MS anyway.
  }
}

export async function releaseOrder(id: number): Promise<Order> {
  return mapOrder(
    await request<ApiOrder>(`/api/orders/${id}/release`, { method: "POST" })
  );
}

export async function addOrderTag(orderId: number, label: string): Promise<Order> {
  return mapOrder(
    await request<ApiOrder>(`/api/orders/${orderId}/tags`, {
      method: "POST",
      body: JSON.stringify({ label }),
    })
  );
}

export async function getOrderStats(): Promise<OrderStats> {
  return request<OrderStats>("/api/orders/stats");
}

/** One courier's share of a period's parcels. */
export type CourierSplit = {
  courier: CourierName;
  sent: number;
  delivered: number;
  returned: number;
  in_transit: number;
};

export type DashboardTotals = {
  orders: number;
  confirmed: number;
  delivered: number;
  /** The month's parcels by courier, for every courier that has any. */
  couriers?: CourierSplit[];
  /** Confirmed by where the parcel went; "none" is not sent yet. */
  confirmed_by_courier?: Partial<Record<CourierName | "none", number>>;
};

export type DashboardPeriod = {
  landed: number;
  processing: number;
  confirmed: number;
  no_response: number;
  cancelled: number;
  manual: number;
  leads: number;
  leads_processing: number;
  leads_confirmed: number;
  /** The chosen days' orders booked with each courier. */
  couriers?: CourierSplit[];
  /** Confirmed by where the parcel went; "none" is not sent yet. */
  confirmed_by_courier?: Partial<Record<CourierName | "none", number>>;
  /** Parcels booked with each courier during these days, by booking time. */
  sent_by_courier?: Partial<Record<CourierName, number>>;
};

export type Performer = {
  user_id: number;
  name: string;
  nickname: string | null;
  confirmed: number;
  handled: number;
};

export type Dashboard = {
  date_from: string;
  date_to: string;
  month: string;
  this_month: DashboardTotals;
  last_month: DashboardTotals;
  period: DashboardPeriod;
  performers: Performer[];
  /** Ranked over orders recovered from the Incomplete list only. */
  lead_performers: Performer[];
};

/** The home page's figures for a range of Dhaka days and the month it ends in. */
export async function getDashboard(from: string, to: string): Promise<Dashboard> {
  return request<Dashboard>(`/api/orders/dashboard?from=${from}&to=${to}`);
}

/**
 * One person's work on one Dhaka day. handled / no_response / cancelled are
 * what they did that day; confirmed onwards are the orders they confirmed
 * that day, judged by where those orders are now (delivered fills in later).
 */
export type StaffDayStats = {
  user_id: number;
  day: string;
  handled: number;
  no_response: number;
  cancelled: number;
  confirmed: number;
  from_incomplete: number;
  delivered: number;
  returned: number;
  /** Sent to the courier, not yet delivered or returned. */
  in_transit: number;
};

export type StaffMember = { user_id: number; name: string; nickname: string | null };

export type StaffStats = {
  month: string;
  staff: StaffMember[];
  days: StaffDayStats[];
};

/** Every person's figures for each day of a month ("2026-10"). */
export async function getStaffStats(month: string): Promise<StaffStats> {
  return request<StaffStats>(`/api/orders/staff-stats?month=${month}`);
}

export type StaffDayOrder = {
  order_id: number;
  order_no: string;
  customer_name: string;
  source: string;
  status: string;
  courier_provider: CourierName | null;
  courier_status: string | null;
  /** The courier's tracking number, once booked. */
  consignment_id: string | null;
  delivered: boolean;
  confirmed_at: string;
};

/** The orders confirmed on one day and where their parcels are now. */
export type DeliveryTeamDay = {
  day: string;
  /** Handed to a courier. */
  sent: number;
  delivered: number;
  returned: number;
  /** With the courier, not yet delivered or returned. */
  in_transit: number;
};

/** The store's parcels for a month, by the day each order was confirmed —
 *  confirmed 31 December, delivered 10 January, is December's. */
export type DeliveryTeam = {
  month: string;
  sent: number;
  delivered: number;
  returned: number;
  in_transit: number;
  days: DeliveryTeamDay[];
  /** The month's parcels by courier, for every courier that has any. */
  couriers?: CourierSplit[];
};

export async function getDeliveryTeam(month: string): Promise<DeliveryTeam> {
  return request<DeliveryTeam>(`/api/orders/delivery-team?month=${month}`);
}

/** One person's parcels still with Pathao, from orders they confirmed in a
 *  month ("2026-10"). Returns and paid returns are finished, so never listed. */
export async function getStaffInTransit(
  userId: number,
  month: string
): Promise<StaffDayOrder[]> {
  return request<StaffDayOrder[]>(
    `/api/orders/staff-stats/in-transit?user_id=${userId}&month=${month}`
  );
}

/** The orders credited to one person on one day, as they stand now. */
export async function getStaffDayOrders(
  userId: number,
  day: string
): Promise<StaffDayOrder[]> {
  return request<StaffDayOrder[]>(
    `/api/orders/staff-stats/day?user_id=${userId}&day=${day}`
  );
}

export type Activity = {
  id: number;
  order_id: number;
  order_no: string;
  customer_name: string;
  event_type: string;
  old_status: string | null;
  new_status: string | null;
  note: string | null;
  created_at: string;
};

/** What one staff member did to orders over those days, newest first. */
export async function getDashboardActivity(
  userId: number,
  from: string,
  to: string,
  leads = false
): Promise<Activity[]> {
  return request<Activity[]>(
    `/api/orders/dashboard/activity?user_id=${userId}&from=${from}&to=${to}` +
      (leads ? "&leads=true" : "")
  );
}

// ---- Auth & users ----

export type AuthUser = {
  id: number;
  email: string;
  name: string;
  nickname: string | null;
  pictureUrl: string | null;
  role: UserRole;
  status: UserStatus;
  /** A CRM admin: an address in PRODUCTION_ADMIN_EMAILS (not merely the
   *  super admin role). Approves and deletes expenses, deletes productions
   *  and chooses who uses those pages. */
  crmAdmin: boolean;
};

type ApiUser = {
  id: number;
  email: string;
  name: string;
  nickname: string | null;
  picture_url: string | null;
  role: UserRole;
  status: UserStatus;
  created_at: string;
  last_active_at: string | null;
  orders_confirmed?: number;
  orders_shipped?: number;
  crm_admin?: boolean;
  pinned?: boolean;
  memberships?: ApiMembership[];
};

type ApiMembership = {
  store_id: number;
  slug: string;
  name: string;
  subtitle?: string | null;
  role: StoreRole;
  crm?: boolean;
  production?: boolean;
};

function mapMembership(m: ApiMembership): Membership {
  return {
    storeId: m.store_id,
    slug: m.slug,
    name: m.name,
    subtitle: m.subtitle ?? null,
    role: m.role,
    crm: m.crm ?? false,
    production: m.production ?? false,
  };
}

function mapAuthUser(user: ApiUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    nickname: user.nickname,
    pictureUrl: user.picture_url,
    role: user.role,
    status: user.status,
    crmAdmin: user.crm_admin ?? false,
  };
}

function mapTeamMember(user: ApiUser): TeamMember {
  return {
    ...mapAuthUser(user),
    joinedAt: user.created_at,
    lastActiveAt: user.last_active_at,
    ordersConfirmed: user.orders_confirmed ?? 0,
    ordersShipped: user.orders_shipped ?? 0,
    pinned: user.pinned ?? false,
    memberships: (user.memberships ?? []).map(mapMembership),
  };
}

/** Choose which of a user's stores they may open the CRM in (super admin):
 *  exactly these, all among the stores they belong to. */
export async function setUserCrm(userId: number, storeIds: number[]): Promise<TeamMember> {
  const user = await request<ApiUser>(`/api/users/${userId}/crm`, {
    method: "PUT",
    body: JSON.stringify({ store_ids: storeIds }),
  });
  return mapTeamMember(user);
}

/** The stores where a user may record productions (super admin). */
export async function setUserProduction(userId: number, storeIds: number[]): Promise<TeamMember> {
  const user = await request<ApiUser>(`/api/users/${userId}/production`, {
    method: "PUT",
    body: JSON.stringify({ store_ids: storeIds }),
  });
  return mapTeamMember(user);
}

/** Replace a user's store memberships (super admin). */
export async function setUserMemberships(
  userId: number,
  memberships: { storeId: number; role: StoreRole }[]
): Promise<TeamMember> {
  const user = await request<ApiUser>(`/api/users/${userId}/memberships`, {
    method: "PUT",
    body: JSON.stringify({
      memberships: memberships.map((m) => ({ store_id: m.storeId, role: m.role })),
    }),
  });
  return mapTeamMember(user);
}

// ---- Stores ----

/** The stores the signed-in user may open: what the switcher lists. */
export async function getMyStores(): Promise<StoreAccess[]> {
  const rows = await request<
    {
      store_id: number;
      slug: string;
      name: string;
      subtitle: string | null;
      role: string;
      template: string;
      crm?: boolean;
      production?: "admin" | "write" | null;
      production_send?: boolean;
      production_mode?: string;
      stock_enabled?: boolean;
    }[]
  >("/api/me/stores");
  return rows.map((r) => ({
    storeId: r.store_id,
    slug: r.slug,
    name: r.name,
    subtitle: r.subtitle ?? null,
    role: r.role,
    template: r.template,
    crm: r.crm ?? false,
    production: r.production ?? null,
    productionSend: r.production_send ?? false,
    productionMode: r.production_mode ?? "cooking",
    stockEnabled: r.stock_enabled ?? false,
  }));
}

export type Store = {
  id: number;
  slug: string;
  name: string;
  /** Shown after the name in the admin ("Nature Bazar — Ecotine"); null = none. */
  subtitle: string | null;
  template: string;
  currency: string;
  /** "NB" in "NB-1042"; unique across stores. */
  orderPrefix: string;
  theme: Record<string, string>;
  /** Repeat-order block in hours; 0 means for good. */
  orderCooldownHours: number;
  /** How the store records production: "cooking" or "batch". */
  productionMode: string;
  /** Keeps a stock of packets (the Stock page). */
  stockEnabled: boolean;
  isActive: boolean;
  /** Set while the store is archived (always inactive then); null otherwise. */
  archivedAt: string | null;
  domains: string[];
  primaryDomain: string | null;
  createdAt: string;
  updatedAt: string;
};

type ApiStore = {
  id: number;
  slug: string;
  name: string;
  subtitle: string | null;
  template: string;
  currency: string;
  order_prefix: string;
  theme: Record<string, string>;
  order_cooldown_hours?: number;
  production_mode?: string;
  stock_enabled?: boolean;
  is_active: boolean;
  archived_at?: string | null;
  domains: string[];
  primary_domain: string | null;
  created_at: string;
  updated_at: string;
};

function mapStore(s: ApiStore): Store {
  return {
    id: s.id,
    slug: s.slug,
    name: s.name,
    subtitle: s.subtitle ?? null,
    template: s.template,
    currency: s.currency,
    orderPrefix: s.order_prefix,
    theme: s.theme ?? {},
    orderCooldownHours: s.order_cooldown_hours ?? 0,
    productionMode: s.production_mode ?? "cooking",
    stockEnabled: s.stock_enabled ?? false,
    isActive: s.is_active,
    archivedAt: s.archived_at ?? null,
    domains: s.domains,
    primaryDomain: s.primary_domain,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
  };
}

export type StoreInput = {
  slug?: string;
  name: string;
  /** "" clears it. */
  subtitle: string;
  template: string;
  currency: string;
  orderPrefix: string;
  theme: Record<string, string>;
  orderCooldownHours: number;
  productionMode: string;
  stockEnabled: boolean;
  domains: string[];
  isActive: boolean;
};

function storeBody(input: StoreInput) {
  return {
    ...(input.slug !== undefined ? { slug: input.slug } : {}),
    name: input.name,
    subtitle: input.subtitle,
    template: input.template,
    currency: input.currency,
    order_prefix: input.orderPrefix,
    theme: input.theme,
    order_cooldown_hours: input.orderCooldownHours,
    production_mode: input.productionMode,
    stock_enabled: input.stockEnabled,
    domains: input.domains,
    is_active: input.isActive,
  };
}

export async function listStores(): Promise<Store[]> {
  return (await request<ApiStore[]>("/api/stores")).map(mapStore);
}

/** What a live probe of one of a store's domains found. */
export type DomainStatus =
  | "ok"
  | "not_published"
  | "wrong_store"
  | "unreachable"
  | "tls_error"
  | "http_error";

export type DomainHealth = {
  host: string;
  isPrimary: boolean;
  /** The hostname is in store_domains (always true for a store's own rows). */
  resolved: boolean;
  resolvedStoreId: number | null;
  status: DomainStatus;
  /** One line for the tooltip. */
  detail: string;
  httpStatus: number | null;
  /** The store the hostname actually answered for, when it named one. */
  reachedStoreSlug: string | null;
};

/**
 * Whether a store's domains really serve it. Deliberately separate from
 * `Store.isActive`, which is only what our own row says: a store can be
 * Active with its DNS still pointing at the old host.
 */
export type StoreHealth = {
  storeId: number;
  isActive: boolean;
  domains: DomainHealth[];
};

type ApiDomainHealth = {
  host: string;
  is_primary: boolean;
  resolved: boolean;
  resolved_store_id: number | null;
  status: DomainStatus;
  detail: string;
  http_status: number | null;
  reached_store_slug: string | null;
};

/** Probes the store's domains server-side; slow by nature, so callers fetch
 *  it after the list is on screen rather than before. */
export async function getStoreHealth(
  storeId: number,
  refresh = false
): Promise<StoreHealth> {
  const res = await request<{
    store_id: number;
    is_active: boolean;
    domains: ApiDomainHealth[];
  }>(`/api/stores/${storeId}/health${refresh ? "?refresh=true" : ""}`);
  return {
    storeId: res.store_id,
    isActive: res.is_active,
    domains: res.domains.map((d) => ({
      host: d.host,
      isPrimary: d.is_primary,
      resolved: d.resolved,
      resolvedStoreId: d.resolved_store_id,
      status: d.status,
      detail: d.detail,
      httpStatus: d.http_status,
      reachedStoreSlug: d.reached_store_slug,
    })),
  };
}

export async function listTemplates(): Promise<string[]> {
  return request<string[]>("/api/stores/templates");
}

export async function createStore(input: StoreInput): Promise<Store> {
  return mapStore(
    await request<ApiStore>("/api/stores", {
      method: "POST",
      body: JSON.stringify(storeBody(input)),
    })
  );
}

export async function updateStore(id: number, input: StoreInput): Promise<Store> {
  const { slug: _slug, ...rest } = storeBody(input);
  void _slug;
  return mapStore(
    await request<ApiStore>(`/api/stores/${id}`, {
      method: "PATCH",
      body: JSON.stringify(rest),
    })
  );
}

/** Archive an inactive store (super admin). Nothing is deleted. */
export async function archiveStore(id: number): Promise<Store> {
  return mapStore(await request<ApiStore>(`/api/stores/${id}/archive`, { method: "POST" }));
}

/** Bring an archived store back; it stays inactive until switched on. */
export async function restoreStore(id: number): Promise<Store> {
  return mapStore(await request<ApiStore>(`/api/stores/${id}/restore`, { method: "POST" }));
}

/** Current session's user, or null when not signed in. */
export async function getMe(): Promise<AuthUser | null> {
  const res = await fetch("/api/auth/me");
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`API ${res.status}`);
  return mapAuthUser(await res.json());
}

export async function loginWithGoogle(credential: string): Promise<AuthUser> {
  const user = await request<ApiUser>("/api/auth/google", {
    method: "POST",
    body: JSON.stringify({ credential }),
  });
  return mapAuthUser(user);
}

export type AuthProviders = {
  google: boolean;
  /** The Google OAuth client id, a runtime value from the API. "" when off. */
  googleClientId: string;
  dev: boolean;
};

/** Which sign-in buttons to show, and the Google client id to use. `dev` is
 * only ever true on a dev server. Null while unknown (API unreachable). */
export async function getAuthProviders(): Promise<AuthProviders | null> {
  try {
    const p = await request<{ google: boolean; google_client_id: string; dev: boolean }>(
      "/api/auth/providers"
    );
    return { google: p.google, googleClientId: p.google_client_id, dev: p.dev };
  } catch {
    return null;
  }
}

/** Development only: sign in as the server's DEV_LOGIN_EMAIL account. */
export async function devLogin(): Promise<AuthUser> {
  const user = await request<ApiUser>("/api/auth/dev-login", { method: "POST" });
  return mapAuthUser(user);
}

export async function logout(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST" });
}

export async function listUsers(): Promise<TeamMember[]> {
  const users = await request<ApiUser[]>("/api/users");
  return users.map(mapTeamMember);
}

export async function updateUser(
  id: number,
  patch: { status?: UserStatus; role?: UserRole; nickname?: string }
): Promise<TeamMember> {
  const user = await request<ApiUser>(`/api/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  return mapTeamMember(user);
}

export async function deleteUser(id: number): Promise<void> {
  const res = await fetch(`/api/users/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error(`API ${res.status}`);
}

// ---------------------------------------------------------------- system

export type TrafficTotals = {
  requests: number;
  throttled: number;
  cooldown: number;
  client_errors: number;
  server_errors: number;
  latency_ms: number;
  avg_latency_ms: number;
};

export type TrafficPoint = Omit<TrafficTotals, "avg_latency_ms"> & {
  minute: string;
};

export type LimiterSnapshot = {
  name: string;
  limit: number;
  window_seconds: number;
  tracked_ips: number;
  blocked_now: number;
  blocked_ips: string[];
  seen_blind_requests: boolean;
};

export type LogEntry = {
  time: string;
  level: string;
  logger: string;
  worker: string;
  message: string;
};

export type OrderFlow = {
  orders_placed: number;
  forms_captured: number;
  confirmed: number;
  cancelled: number;
};

export type VisitorPeriod = {
  key: "today" | "last_7d" | "last_30d";
  label: string;
  since: string;
  page_views: number;
  visitors: number;
  orders: number;
  /** Web orders per hundred visitors; null when nobody visited. */
  conversion_pct: number | null;
};

export type SystemOverview = {
  generated_at: string;
  visitors: {
    periods: VisitorPeriod[];
    /** When visit counting began; null until the first page view lands. */
    since: string | null;
    retain_days: number;
  };
  database: {
    ok: boolean;
    latency_ms: number;
    size_bytes: number;
    version: string;
    pool: { size: number; in_use: number; overflow: number; max_overflow: number };
  };
  traffic: {
    per_minute: TrafficPoint[];
    last_hour: TrafficTotals;
    last_24h: TrafficTotals;
    flush_every_seconds: number;
  };
  orders: {
    flow: { last_hour: OrderFlow; last_24h: OrderFlow };
    by_status: Record<string, number>;
    total: number;
    pending_signins: number;
  };
  rate_limits: {
    limiters: LimiterSnapshot[];
    client_ip_header: string;
  };
  request: {
    client_ip: string | null;
    client_ip_visible: boolean;
    client_ip_header: string;
    client_ip_header_present: boolean;
    via_cloudflare: boolean;
    country: string | null;
  };
  server: {
    load: [number, number, number];
    cpus: number;
    memory_total: number | null;
    memory_available: number | null;
    disk_total: number;
    disk_free: number;
  };
  process: {
    worker: string;
    started_at: string;
    uptime_seconds: number;
    workers_configured: number;
    python: string;
  };
  integrations: {
    meta_pixel: boolean;
    meta_capi: boolean;
    meta_test_mode: boolean;
    // Conversions API events Meta never accepted, parked for a resend, and
    // deliveries this worker still has in flight.
    meta_capi_failed: number;
    meta_capi_pending: number;
    google_login: boolean;
    secure_cookies: boolean;
  };
  recent_logs: LogEntry[];
};

/** Super admin only: everything the System page shows, in one call. */
export function getSystemOverview(): Promise<SystemOverview> {
  return request<SystemOverview>("/api/system/overview");
}

export type CapiResendResult = { sent: number; failed: number; remaining: number };

/** Super admin only: try the parked Conversions API events once more. */
export function resendFailedCapiEvents(): Promise<CapiResendResult> {
  return request<CapiResendResult>("/api/system/capi/failed/resend", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

// --- Products ---------------------------------------------------------------

type ApiVariant = {
  id: number;
  product_id: number;
  label: string;
  image_url: string | null;
  default_quantity: number;
  stock_packets?: number;
  unit_price: number;
  sku: string;
  is_default: boolean;
};

type ApiProduct = {
  id: number;
  title: string;
  description: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  variants: ApiVariant[];
};

function mapVariant(v: ApiVariant): Variant {
  return {
    id: v.id,
    productId: v.product_id,
    label: v.label,
    imageUrl: v.image_url,
    defaultQuantity: v.default_quantity,
    stockPackets: v.stock_packets ?? 1,
    unitPrice: v.unit_price,
    sku: v.sku,
    isDefault: v.is_default,
  };
}

function mapProduct(p: ApiProduct): Product {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    isActive: p.is_active,
    variants: p.variants.map(mapVariant),
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}

/** One version as the editor sends it: an id to update, or null for new. */
export type VariantSaveInput = {
  id: number | null;
  label: string;
  defaultQuantity: number;
  /** Packets one of this option takes out of stock. */
  stockPackets: number;
  unitPrice: number;
  sku: string;
  isDefault: boolean;
};

/** The whole product as the editor holds it. */
export type ProductSaveInput = {
  title: string;
  description: string;
  variants: VariantSaveInput[];
};

/**
 * The store's products. By default the store the admin shell is working in;
 * `storeId` names another one, for the super admin editing a store they have
 * not switched to (the header override wins over the shell's choice).
 */
export async function listProducts(storeId?: number): Promise<Product[]> {
  const init = storeId === undefined ? undefined : { headers: { "X-Admin-Store": String(storeId) } };
  return (await request<ApiProduct[]>("/api/products", init)).map(mapProduct);
}

/**
 * Save a product — name, versions and description — in one request and one
 * transaction. Versions left out of the list are deleted. Answers with the
 * product and the versions' ids in the order they were sent, so a picture
 * can be attached to a row that did not exist before the save.
 */
export async function saveProduct(
  input: ProductSaveInput,
  id: number | null
): Promise<{ product: Product; variantIds: number[] }> {
  const body = JSON.stringify({
    title: input.title,
    description: input.description,
    variants: input.variants.map((v) => ({
      id: v.id,
      label: v.label,
      default_quantity: v.defaultQuantity,
      stock_packets: v.stockPackets,
      unit_price: v.unitPrice,
      sku: v.sku,
      is_default: v.isDefault,
    })),
  });
  const out = await request<{ product: ApiProduct; variant_ids: number[] }>(
    id === null ? "/api/products" : `/api/products/${id}`,
    { method: id === null ? "POST" : "PUT", body }
  );
  return { product: mapProduct(out.product), variantIds: out.variant_ids };
}

/** Make one product the live one. Returns the whole list, already re-ordered. */
export async function activateProduct(id: number): Promise<Product[]> {
  return (
    await request<ApiProduct[]>(`/api/products/${id}/activate`, {
      method: "POST",
    })
  ).map(mapProduct);
}

export async function deleteProduct(id: number): Promise<void> {
  await requestVoid(`/api/products/${id}`, { method: "DELETE" });
}

/**
 * Upload a variant's image. Sent as multipart, so this bypasses `request` —
 * that helper forces a JSON content type, and the browser has to set its own
 * multipart boundary here.
 */
export async function uploadVariantImage(
  productId: number,
  variantId: number,
  file: File
): Promise<Product> {
  const form = new FormData();
  form.append("file", file);
  return mapProduct(
    await requestForm<ApiProduct>(
      `/api/products/${productId}/variants/${variantId}/image`,
      form
    )
  );
}


// --- Manual orders ----------------------------------------------------------

export type ManualOrderInput = {
  customerName: string;
  phone: string;
  address: string;
  items: { variantId: number; quantity: number; unitPriceOverride?: number }[];
  comment?: string;
  /** true drops it straight into Confirmed; false leaves it on Web Order List. */
  approved: boolean;
  /** A total staff negotiated on the phone, overriding the catalogue sum. */
  totalOverride?: number;
  /** Where Pathao delivers, as the parser filled it in or staff picked it. */
  pathaoLocation?: PathaoLocation;
};

/**
 * Create an order on the customer's behalf. Prices come from the catalogue
 * unless a line carries a staff-typed unitPriceOverride (a discount agreed on
 * the phone) — the API validates and bounds it, so a tampered browser still
 * can't set its own total.
 */
export async function createManualOrder(
  input: ManualOrderInput
): Promise<Order> {
  return mapOrder(
    await request<ApiOrder>("/api/orders/manual", {
      method: "POST",
      body: JSON.stringify({
        customer_name: input.customerName,
        phone: input.phone,
        address: input.address,
        items: input.items.map((i) => ({
          variant_id: i.variantId,
          quantity: i.quantity,
          unit_price_override: i.unitPriceOverride ?? null,
        })),
        comment: input.comment ?? "",
        approved: input.approved,
        total_override: input.totalOverride ?? null,
        pathao_location: input.pathaoLocation
          ? locationBody(input.pathaoLocation)
          : null,
      }),
    })
  );
}

export type PhoneLookup = {
  /** Orders this number actually placed. */
  orders: Order[];
  /** Storefront forms this number filled in but never submitted. */
  incomplete: Order[];
};

/**
 * What this number has done before. Informational only — it never stops staff
 * taking another order, it just lets them say "this one is already on its way"
 * before the customer repeats themselves.
 *
 * Abandoned forms come back separately: nothing was ordered, so it is a lead
 * to close rather than a delivery to explain.
 *
 * These are whole orders, not summaries, so opening one from the results costs
 * no extra request.
 */
export async function lookupOrdersByPhone(
  phone: string
): Promise<PhoneLookup> {
  const data = await request<{
    phone: string;
    orders: ApiOrder[];
    incomplete: ApiOrder[];
  }>(`/api/orders/lookup?phone=${encodeURIComponent(phone)}`);

  return {
    orders: (data.orders ?? []).map(mapOrder),
    incomplete: (data.incomplete ?? []).map(mapOrder),
  };
}

// ---- Store settings (integrations; secrets never come back) ----

/** Carrybee's product types: 1 parcel, 2 book, 3 document. */
export type CarrybeeProductType = 1 | 2 | 3;

/** A courier account as a store's settings show it (Settings → Courier holds the rest). */
export type CourierAccountBrief = {
  id: number;
  courier: CourierName;
  name: string;
  clientId: string;
  /** Pathao's merchant login email; empty for Carrybee. */
  username: string;
  /** Relative to the admin's origin. */
  webhookPath: string;
  webhookSecretSet: boolean;
  integrationHeaderSet: boolean;
};

type ApiCourierAccountBrief = {
  id: number;
  courier: CourierName;
  name: string;
  client_id: string;
  username: string;
  webhook_path: string;
  webhook_secret_set: boolean;
  integration_header_set: boolean;
};

function mapAccountBrief(a: ApiCourierAccountBrief): CourierAccountBrief {
  return {
    id: a.id,
    courier: a.courier,
    name: a.name,
    clientId: a.client_id,
    username: a.username,
    webhookPath: a.webhook_path,
    webhookSecretSet: a.webhook_secret_set,
    integrationHeaderSet: a.integration_header_set,
  };
}

export type StoreSettings = {
  metaPixelId: string;
  metaTestEventCode: string;
  metaCapiTokenSet: boolean;
  metaCapiTokenHint: string | null;
  /** The courier account in use; null until a super admin picks one. */
  pathaoAccount: CourierAccountBrief | null;
  pathaoStoreId: number | null;
  pathaoItemType: "document" | "parcel" | "fragile";
  pathaoEnabled: boolean;
  pathaoParcelWeightKg: string;
  carrybeeAccount: CourierAccountBrief | null;
  carrybeeEnabled: boolean;
  carrybeeStoreId: string;
  carrybeeProductType: CarrybeeProductType;
  carrybeeItemWeightG: number;
  carrybeeSandbox: boolean;
  bdcourierApiKeySet: boolean;
  bdcourierApiKeyHint: string | null;
  encryptionAvailable: boolean;
  /** Super admins pick the accounts, from these. */
  canChooseAccounts: boolean;
  accountOptions: CourierAccountBrief[];
};

type ApiStoreSettings = {
  meta_pixel_id: string;
  meta_test_event_code: string;
  meta_capi_token_set: boolean;
  meta_capi_token_hint: string | null;
  pathao_account: ApiCourierAccountBrief | null;
  pathao_store_id: number | null;
  pathao_item_type: "document" | "parcel" | "fragile";
  pathao_enabled: boolean;
  pathao_parcel_weight_kg: string | number;
  carrybee_account: ApiCourierAccountBrief | null;
  carrybee_enabled: boolean;
  carrybee_store_id: string;
  carrybee_product_type: CarrybeeProductType;
  carrybee_item_weight_g: number;
  carrybee_sandbox: boolean;
  bdcourier_api_key_set: boolean;
  bdcourier_api_key_hint: string | null;
  encryption_available: boolean;
  can_choose_accounts: boolean;
  account_options: ApiCourierAccountBrief[];
};

function mapSettings(s: ApiStoreSettings): StoreSettings {
  return {
    metaPixelId: s.meta_pixel_id,
    metaTestEventCode: s.meta_test_event_code,
    metaCapiTokenSet: s.meta_capi_token_set,
    metaCapiTokenHint: s.meta_capi_token_hint,
    pathaoAccount: s.pathao_account ? mapAccountBrief(s.pathao_account) : null,
    pathaoStoreId: s.pathao_store_id,
    pathaoItemType: s.pathao_item_type,
    pathaoEnabled: s.pathao_enabled,
    pathaoParcelWeightKg: String(s.pathao_parcel_weight_kg),
    carrybeeAccount: s.carrybee_account ? mapAccountBrief(s.carrybee_account) : null,
    carrybeeEnabled: s.carrybee_enabled,
    carrybeeStoreId: s.carrybee_store_id,
    carrybeeProductType: s.carrybee_product_type,
    carrybeeItemWeightG: s.carrybee_item_weight_g,
    carrybeeSandbox: s.carrybee_sandbox,
    bdcourierApiKeySet: s.bdcourier_api_key_set,
    bdcourierApiKeyHint: s.bdcourier_api_key_hint,
    encryptionAvailable: s.encryption_available,
    canChooseAccounts: s.can_choose_accounts,
    accountOptions: s.account_options.map(mapAccountBrief),
  };
}

/** Secret fields: undefined keeps the stored value, "" clears it, text sets it. */
export type StoreSettingsInput = {
  metaPixelId: string;
  metaCapiToken?: string;
  metaTestEventCode: string;
  /** Super admins only; left out (undefined) it is not touched. */
  pathaoCourierAccountId?: number | null;
  pathaoStoreId: number | null;
  pathaoItemType: "document" | "parcel" | "fragile";
  pathaoEnabled: boolean;
  pathaoParcelWeightKg: string;
  carrybeeCourierAccountId?: number | null;
  carrybeeEnabled: boolean;
  carrybeeStoreId: string;
  carrybeeProductType: CarrybeeProductType;
  carrybeeItemWeightG: number;
  bdcourierApiKey?: string;
};

export async function getStoreSettings(storeId: number): Promise<StoreSettings> {
  return mapSettings(await request<ApiStoreSettings>(`/api/stores/${storeId}/settings`));
}

export async function saveStoreSettings(
  storeId: number,
  input: StoreSettingsInput
): Promise<StoreSettings> {
  const body: Record<string, unknown> = {
    meta_pixel_id: input.metaPixelId,
    meta_capi_token: input.metaCapiToken ?? null,
    meta_test_event_code: input.metaTestEventCode,
    pathao_store_id: input.pathaoStoreId,
    pathao_item_type: input.pathaoItemType,
    pathao_parcel_weight_kg: input.pathaoParcelWeightKg,
    pathao_enabled: input.pathaoEnabled,
    carrybee_enabled: input.carrybeeEnabled,
    carrybee_store_id: input.carrybeeStoreId,
    carrybee_product_type: input.carrybeeProductType,
    carrybee_item_weight_g: input.carrybeeItemWeightG,
    bdcourier_api_key: input.bdcourierApiKey ?? null,
  };
  // Sent only when chosen: the API acts on an account id only if present.
  if (input.pathaoCourierAccountId !== undefined) {
    body.pathao_courier_account_id = input.pathaoCourierAccountId;
  }
  if (input.carrybeeCourierAccountId !== undefined) {
    body.carrybee_courier_account_id = input.carrybeeCourierAccountId;
  }
  return mapSettings(
    await request<ApiStoreSettings>(`/api/stores/${storeId}/settings`, {
      method: "PUT",
      body: JSON.stringify(body),
    })
  );
}

// ---- Courier accounts (Settings → Courier, super admin) ----

export type CourierAccount = CourierAccountBrief & {
  clientSecretSet: boolean;
  clientSecretHint: string | null;
  passwordSet: boolean;
  clientContextSet: boolean;
  clientContextHint: string | null;
  webhookSecretHint: string | null;
  integrationHeader: string;
  sandbox: boolean;
  /** The stores booking through it; an account in use cannot be deleted. */
  usedBy: { storeId: number; name: string }[];
};

type ApiCourierAccount = ApiCourierAccountBrief & {
  client_secret_set: boolean;
  client_secret_hint: string | null;
  password_set: boolean;
  client_context_set: boolean;
  client_context_hint: string | null;
  webhook_secret_hint: string | null;
  integration_header: string;
  sandbox: boolean;
  used_by: { store_id: number; name: string }[];
};

function mapAccount(a: ApiCourierAccount): CourierAccount {
  return {
    ...mapAccountBrief(a),
    clientSecretSet: a.client_secret_set,
    clientSecretHint: a.client_secret_hint,
    passwordSet: a.password_set,
    clientContextSet: a.client_context_set,
    clientContextHint: a.client_context_hint,
    webhookSecretHint: a.webhook_secret_hint,
    integrationHeader: a.integration_header,
    sandbox: a.sandbox,
    usedBy: a.used_by.map((s) => ({ storeId: s.store_id, name: s.name })),
  };
}

/** Secret fields: undefined keeps the stored value, "" clears it, text sets it. */
export type CourierAccountInput = {
  courier: CourierName;
  name: string;
  clientId: string;
  clientSecret?: string;
  /** Pathao only. */
  username: string;
  password?: string;
  /** Carrybee only. */
  clientContext?: string;
  webhookSecret?: string;
  integrationHeader: string;
};

function accountBody(input: CourierAccountInput): string {
  return JSON.stringify({
    courier: input.courier,
    name: input.name,
    client_id: input.clientId,
    client_secret: input.clientSecret ?? null,
    username: input.username,
    password: input.password ?? null,
    client_context: input.clientContext ?? null,
    webhook_secret: input.webhookSecret ?? null,
    integration_header: input.integrationHeader,
  });
}

export async function listCourierAccounts(): Promise<CourierAccount[]> {
  return (await request<ApiCourierAccount[]>("/api/courier-accounts")).map(mapAccount);
}

export async function createCourierAccount(input: CourierAccountInput): Promise<CourierAccount> {
  return mapAccount(
    await request<ApiCourierAccount>("/api/courier-accounts", {
      method: "POST",
      body: accountBody(input),
    })
  );
}

export async function updateCourierAccount(
  id: number,
  input: CourierAccountInput
): Promise<CourierAccount> {
  return mapAccount(
    await request<ApiCourierAccount>(`/api/courier-accounts/${id}`, {
      method: "PUT",
      body: accountBody(input),
    })
  );
}

export async function deleteCourierAccount(id: number): Promise<void> {
  await requestVoid(`/api/courier-accounts/${id}`, { method: "DELETE" });
}

export type CourierAccountTest = {
  sandbox: boolean;
  /** The courier's pickup stores this account can book from. */
  stores: { id: string; name: string; address: string }[];
  error: string | null;
};

export async function testCourierAccount(id: number): Promise<CourierAccountTest> {
  const r = await request<{ sandbox: boolean; stores: Record<string, unknown>[]; error: string | null }>(
    `/api/courier-accounts/${id}/test`,
    { method: "POST" }
  );
  return {
    sandbox: r.sandbox,
    // Pathao spells them store_id / store_name, Carrybee id / name.
    stores: r.stores.map((s) => ({
      id: String(s.store_id ?? s.id ?? ""),
      name: String(s.store_name ?? s.name ?? ""),
      address: String(s.store_address ?? s.address ?? ""),
    })),
    error: r.error,
  };
}

// ---- Store content (the template's pictures, per store) ----

export type StoreContent = { template: string; content: Record<string, string> };

export async function getStoreContent(storeId: number): Promise<StoreContent> {
  return request<StoreContent>(`/api/stores/${storeId}/content`);
}

/** Replace the template's default picture for `key` with a file. */
export async function uploadStoreImage(
  storeId: number,
  key: string,
  file: File
): Promise<StoreContent> {
  const body = new FormData();
  body.append("file", file);
  return requestForm<StoreContent>(`/api/stores/${storeId}/content/${key}`, body, "PUT");
}

/** Back to the template's default picture for `key`. */
export async function resetStoreImage(storeId: number, key: string): Promise<StoreContent> {
  return request<StoreContent>(`/api/stores/${storeId}/content/${key}`, { method: "DELETE" });
}

// ---- Pathao connection test (saved credentials) ----

export type PathaoTest = {
  enabled: boolean;
  sandbox: boolean;
  baseUrl: string;
  storeId: number;
  stores: { id: number; name: string; address: string }[];
  error: string | null;
};

export async function testPathao(storeId: number): Promise<PathaoTest> {
  const r = await request<{
    enabled: boolean;
    sandbox: boolean;
    base_url: string;
    store_id: number;
    stores: Record<string, unknown>[];
    error: string | null;
  }>(`/api/stores/${storeId}/settings/pathao-test`, { method: "POST" });
  return {
    enabled: r.enabled,
    sandbox: r.sandbox,
    baseUrl: r.base_url,
    storeId: r.store_id,
    stores: r.stores.map((s) => ({
      id: Number(s.store_id ?? s.id ?? 0),
      name: String(s.store_name ?? s.name ?? ""),
      address: String(s.store_address ?? s.address ?? ""),
    })),
    error: r.error,
  };
}

// ---- Carrybee connection test (saved credentials) ----

export type CarrybeeTest = {
  configured: boolean;
  sandbox: boolean;
  baseUrl: string;
  storeId: string;
  stores: {
    id: string;
    name: string;
    address: string;
    status: string;
    isDefaultPickup: boolean;
  }[];
  error: string | null;
};

export async function testCarrybee(storeId: number): Promise<CarrybeeTest> {
  const r = await request<{
    configured: boolean;
    sandbox: boolean;
    base_url: string;
    store_id: string;
    stores: Record<string, unknown>[];
    error: string | null;
  }>(`/api/stores/${storeId}/settings/carrybee-test`, { method: "POST" });
  return {
    configured: r.configured,
    sandbox: r.sandbox,
    baseUrl: r.base_url,
    storeId: r.store_id,
    stores: r.stores.map((s) => ({
      id: String(s.id ?? ""),
      name: String(s.name ?? ""),
      address: String(s.address ?? ""),
      status: String(s.status ?? ""),
      isDefaultPickup: Boolean(s.is_default_pickup_store),
    })),
    error: r.error,
  };
}

// ---- BDCourier ----

/** The customer's courier history for a phone (manual order form). 503
 * when the store has no BDCourier key: callers treat that as "no data". */
export async function getFraudCheck(phone: string): Promise<FraudCheck | null> {
  const data = await request<ApiFraudCheck>(
    `/api/orders/fraud-check?phone=${encodeURIComponent(phone)}`
  );
  return mapFraud(data);
}

/** Ask BDCourier again for an order's phone and pin the answer to the order. */
export async function recheckOrderFraud(
  orderId: number,
  force = true
): Promise<Order> {
  return mapOrder(
    await request<ApiOrder>(
      `/api/orders/${orderId}/fraud-check?force=${force}`,
      { method: "POST" }
    )
  );
}

// ---- Expenses (CRM) ----

export type PaymentMethod = "cash" | "bkash" | "nagad" | "bank_transfer" | "card" | "other";

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "bkash", label: "bKash" },
  { value: "nagad", label: "Nagad" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "other", label: "Other" },
];

export type ExpenseStatus = "pending" | "approved";

export type Expense = {
  id: number;
  /** Stamped by the server when the expense was added. */
  spent_at: string;
  category: string;
  item: string;
  amount: number;
  /** null on the expenses a production sends. */
  payment_method: PaymentMethod | null;
  note: string | null;
  added_by_name: string;
  added_by_id: number | null;
  /** Who typed it: they and the CRM admins may edit it. */
  created_by_id: number | null;
  /** Pending until a CRM admin (PRODUCTION_ADMIN_EMAILS) approves it. */
  status: ExpenseStatus;
  approved_at: string | null;
  /** The production day that filed this expense (its date), or null for one
   *  typed by hand. Such an expense is changed only on that day. */
  production_day: string | null;
  production_part: string | null;
  /** Receipts or screenshots attached, kept in Google Drive. */
  proof_count: number;
  /** Which ones, oldest first (the table shows the first as a thumbnail). */
  proofs: { id: number; mime_type: string }[];
};

/** What the drawer sends. No date: the server stamps it. added_by_name is
 *  honoured for a super admin only. */
export type ExpenseInput = {
  category: string;
  item: string;
  amount: number;
  payment_method: PaymentMethod;
  note?: string | null;
  added_by_name?: string | null;
};

/** icon is a key from components/admin/expense-icons.tsx. id is null for
 *  the defaults, which cannot be removed. */
export type ExpenseCategory = {
  id: number | null;
  name: string;
  icon: string;
  default: boolean;
};

/** Removes one of the store's own categories; returns the whole list. */
export async function deleteExpenseCategory(id: number): Promise<ExpenseCategory[]> {
  return request<ExpenseCategory[]>(`/api/expenses/categories/${id}`, { method: "DELETE" });
}

export type ExpenseAmount = { label: string; amount: number };

export type ExpenseSummary = {
  day: string;
  day_total: number;
  day_count: number;
  previous_day_total: number;
  /** This month, 1st to today — whatever `day` is — against the same days of last month. */
  month_total: number;
  previous_month_total: number;
  by_category: ExpenseAmount[];
};

/** Total spent each of the `days` days ending on `day`, oldest first, empty
 *  days included as 0; label is the date. */
export async function getExpenseTrend(day: string, days: number): Promise<ExpenseAmount[]> {
  return request<ExpenseAmount[]>(`/api/expenses/trend?day=${day}&days=${days}`);
}

/** One day's expenses, or every day from start to end (inclusive). */
export async function listExpenses(
  span: { day: string } | { start: string; end: string }
): Promise<Expense[]> {
  const q = new URLSearchParams(span);
  return request<Expense[]>(`/api/expenses?${q}`);
}

/** Approves an expense or puts it back to pending (CRM admins only). */
export async function setExpenseStatus(id: number, status: ExpenseStatus): Promise<Expense> {
  return request<Expense>(`/api/expenses/${id}/status`, {
    method: "PUT",
    body: JSON.stringify({ status }),
  });
}

/** The given expenses as a PDF, made on the server. */
export async function getExpenseReport(ids: number[]): Promise<Blob> {
  return requestBlob("/api/expenses/report", { method: "POST", body: JSON.stringify({ ids }) });
}

export async function getExpenseSummary(day: string): Promise<ExpenseSummary> {
  return request<ExpenseSummary>(`/api/expenses/summary?day=${day}`);
}

export async function addExpense(input: ExpenseInput): Promise<Expense> {
  return request<Expense>("/api/expenses", { method: "POST", body: JSON.stringify(input) });
}

export async function editExpense(id: number, input: ExpenseInput): Promise<Expense> {
  return request<Expense>(`/api/expenses/${id}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function deleteExpense(id: number): Promise<void> {
  await requestVoid(`/api/expenses/${id}`, { method: "DELETE" });
}

export async function listExpenseCategories(): Promise<ExpenseCategory[]> {
  return request<ExpenseCategory[]>("/api/expenses/categories");
}

/** Adds a category; returns the store's whole list. */
export async function addExpenseCategory(
  name: string,
  icon: string
): Promise<ExpenseCategory[]> {
  return request<ExpenseCategory[]>("/api/expenses/categories", {
    method: "POST",
    body: JSON.stringify({ name, icon }),
  });
}

// ---- Expense proofs (Google Drive) ----

export type ExpenseProof = {
  id: number;
  filename: string;
  mime_type: string;
  size: number;
  created_at: string;
};

export async function listExpenseProofs(expenseId: number): Promise<ExpenseProof[]> {
  return request<ExpenseProof[]>(`/api/expenses/${expenseId}/proofs`);
}

/** Attaches files to an expense (stored in Drive); returns all its proofs. */
export async function uploadExpenseProofs(
  expenseId: number,
  files: File[]
): Promise<ExpenseProof[]> {
  const body = new FormData();
  for (const f of files) body.append("files", f);
  return requestForm<ExpenseProof[]>(`/api/expenses/${expenseId}/proofs`, body);
}

export async function deleteExpenseProof(proofId: number): Promise<void> {
  await requestVoid(`/api/expenses/proofs/${proofId}`, { method: "DELETE" });
}

/** The proof file itself, for showing in the admin only (see requestBlob). */
export async function getExpenseProofFile(proofId: number): Promise<Blob> {
  return requestBlob(`/api/expenses/proofs/${proofId}/file`);
}

/** A small preview of a proof (photos and PDFs), for the table. */
export async function getExpenseProofThumb(proofId: number): Promise<Blob> {
  return requestBlob(`/api/expenses/proofs/${proofId}/thumb`);
}

// ---- Google Drive connection (super admin) ----

export type DriveStatus = {
  /** The OAuth client is set in the server's environment. */
  configured: boolean;
  connected: boolean;
  account_email: string | null;
  root_folder: string;
  connected_at: string | null;
};

export async function getDriveStatus(): Promise<DriveStatus> {
  return request<DriveStatus>("/api/drive/status");
}

/** Google's consent page to send the browser to. */
export async function connectDrive(): Promise<string> {
  return (await request<{ url: string }>("/api/drive/connect", { method: "POST" })).url;
}

export async function disconnectDrive(): Promise<void> {
  await requestVoid("/api/drive/disconnect", { method: "POST" });
}

// ---- Sending a proof from a phone (QR code) ----

export type DropFile = { id: number; filename: string; mime_type: string; size: number };

export type ProofDrop = { id: number; expires_at: string; files: DropFile[] };

/** A new phone-upload link; `token` is the secret for the QR code, given
 *  only here. */
export async function createProofDrop(): Promise<ProofDrop & { token: string }> {
  return request<ProofDrop & { token: string }>("/api/proof-drops", { method: "POST" });
}

export async function getProofDrop(dropId: number): Promise<ProofDrop> {
  return request<ProofDrop>(`/api/proof-drops/${dropId}`);
}

export async function getProofDropThumb(dropId: number, fileId: number): Promise<Blob> {
  return requestBlob(`/api/proof-drops/${dropId}/files/${fileId}/thumb`);
}

export async function removeProofDropFile(dropId: number, fileId: number): Promise<void> {
  await requestVoid(`/api/proof-drops/${dropId}/files/${fileId}`, { method: "DELETE" });
}

/** Files the phone's pictures with a saved expense. */
export async function attachProofDrop(dropId: number, expenseId: number): Promise<ExpenseProof[]> {
  return request<ExpenseProof[]>(`/api/proof-drops/${dropId}/attach/${expenseId}`, {
    method: "POST",
  });
}

export async function discardProofDrop(dropId: number): Promise<void> {
  await requestVoid(`/api/proof-drops/${dropId}`, { method: "DELETE" });
}

/** The phone page's view of a drop (no sign-in; the link is the key). */
export type DropInfo = {
  store_name: string;
  expires_at: string;
  received: number;
  max_files: number;
  max_bytes: number;
};

// ---- Production cost (CRM) ----

/** Times are "HH:MM" going in and "HH:MM:SS" coming back. */
export type ProductionShift = { starts: string; ends: string; cooks: number | null };

export type ProductionMaterial = {
  item: string;
  quantity: number | null;
  unit: string | null;
  unit_price: number | null;
  /** Worked out by the server: quantity × unit price, or the lump sum. */
  amount: number;
};

export type ProductionBatch = {
  product: string;
  patils: number;
  jars_per_patil: number;
  jars: number;
};

export type ProductionMisc = { purpose: string; amount: number; note: string | null };

/** Cooks paid neither the male nor the female rate: so many at this rate. */
export type ProductionExtraCooks = { label: string | null; cooks: number; rate: number };

/** A production day as saved; every total was worked out by the server. */
export type ProductionDay = {
  day: string;
  starts_at: string | null;
  ends_at: string | null;
  shifts: ProductionShift[];
  male_cooks: number;
  male_rate: number;
  female_cooks: number;
  female_rate: number;
  extra_cooks: ProductionExtraCooks[];
  gas_cost: number;
  packaging_cost: number;
  note: string | null;
  materials: ProductionMaterial[];
  batches: ProductionBatch[];
  misc: ProductionMisc[];
  materials_cost: number;
  labour_cost: number;
  misc_cost: number;
  total_cost: number;
  patils: number;
  jars: number;
  cost_per_jar: number;
  updated_at: string;
  /** When it was sent to Expenses; set means it can no longer be changed. */
  sent_at: string | null;
};

/** What the drawer sends. No totals: the server works them out. A material
 *  line names one of the store's items (the server adds its unit) and gives
 *  quantity and that day's unit_price, or a lump-sum amount. */
export type ProductionDayInput = {
  starts_at: string | null;
  ends_at: string | null;
  shifts: ProductionShift[];
  male_cooks: number;
  male_rate: number;
  female_cooks: number;
  female_rate: number;
  extra_cooks: ProductionExtraCooks[];
  gas_cost: number;
  packaging_cost: number;
  materials: {
    item: string;
    quantity: string | null;
    unit_price: number | null;
    amount: number | null;
  }[];
  batches: { product: string; patils: number; jars_per_patil: number }[];
  misc: { purpose: string; amount: number; note: string | null }[];
  note: string | null;
};

export type ProductionDaySummary = {
  day: string;
  /** Sent to Expenses, so locked. */
  sent: boolean;
  products: number;
  /** What was cooked, in the order entered. */
  product_names: string[];
  patils: number;
  jars: number;
  total_cost: number;
  cost_per_jar: number;
};

/** Something the store cooks. icon is a key from
 *  components/admin/production/product-icons.tsx. */
export type ProductionProduct = { id: number; name: string; icon: string };

export const PRODUCTION_UNITS = [
  "kg",
  "g",
  "L",
  "ml",
  "pcs",
  "dozen",
  "packet",
  "bottle",
  "ream",
  "roll",
] as const;
export type ProductionUnit = (typeof PRODUCTION_UNITS)[number];

/** How a unit reads on screen. The API stores and checks the code; the
 *  admin shows the bazar in Bangla. */
export const UNIT_LABELS: Record<ProductionUnit, string> = {
  kg: "কেজি",
  g: "গ্রাম",
  L: "লিটার",
  ml: "মিলি",
  pcs: "পিস",
  dozen: "ডজন",
  packet: "প্যাকেট",
  bottle: "বোতল",
  ream: "রিম",
  roll: "রোল",
};

/** A unit code in Bangla; an unknown code (a newer API) shows as it is. */
export function unitLabel(unit: string | null | undefined): string {
  return unit ? (UNIT_LABELS[unit as ProductionUnit] ?? unit) : "";
}

/** A raw material the store buys: a name and its unit, no price (each day
 *  records what it paid). */
export type ProductionItem = { id: number; name: string; unit: ProductionUnit };

/** Purposes used before, and each raw material's last unit price by name. */
export type ProductionSuggestions = { purposes: string[]; last_prices: Record<string, number> };

/** The day as saved, or null when it is not a production day. */
export async function getProductionDay(day: string): Promise<ProductionDay | null> {
  return request<ProductionDay | null>(`/api/production/days/${day}`);
}

/** Production days, newest first, between start and end (inclusive). */
export async function listProductionDays(opts: {
  start?: string;
  end?: string;
  limit?: number;
}): Promise<ProductionDaySummary[]> {
  const q = new URLSearchParams();
  if (opts.start) q.set("start", opts.start);
  if (opts.end) q.set("end", opts.end);
  if (opts.limit) q.set("limit", String(opts.limit));
  return request<ProductionDaySummary[]>(`/api/production/days?${q}`);
}

/** Records the day's production, or replaces it. With fromDay, the
 *  production saved on that date is moved to `day` (super admin only). */
export async function saveProductionDay(
  day: string,
  input: ProductionDayInput,
  fromDay?: string
): Promise<ProductionDay> {
  const move = fromDay && fromDay !== day ? `?from_day=${fromDay}` : "";
  return request<ProductionDay>(`/api/production/days/${day}${move}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

/** Sends the production's raw materials, cook salary and other costs to
 *  Expenses, once; the production is locked from then on. */
export async function sendProductionToExpenses(day: string): Promise<ProductionDay> {
  return request<ProductionDay>(`/api/production/days/${day}/send`, { method: "POST" });
}

/** An expense a production sent. */
export type SentExpense = {
  id: number;
  item: string;
  amount: number;
  note: string | null;
  status: ExpenseStatus;
};

/** What the production sent to Expenses (what deleting it deletes too). */
export async function listProductionExpenses(day: string): Promise<SentExpense[]> {
  return request<SentExpense[]>(`/api/production/days/${day}/expenses`);
}

/** Makes the day an ordinary day again. */
export async function deleteProductionDay(day: string): Promise<void> {
  await requestVoid(`/api/production/days/${day}`, { method: "DELETE" });
}

export async function listProductionProducts(): Promise<ProductionProduct[]> {
  return request<ProductionProduct[]>("/api/production/products");
}

/** Adds a product, or edits one when id is given; returns the whole list. */
export async function saveProductionProduct(
  input: { name: string; icon: string },
  id?: number
): Promise<ProductionProduct[]> {
  return request<ProductionProduct[]>(
    id === undefined ? "/api/production/products" : `/api/production/products/${id}`,
    { method: id === undefined ? "POST" : "PUT", body: JSON.stringify(input) }
  );
}

/** Removes a product; returns the whole list. */
export async function deleteProductionProduct(id: number): Promise<ProductionProduct[]> {
  return request<ProductionProduct[]>(`/api/production/products/${id}`, { method: "DELETE" });
}

export async function listProductionItems(): Promise<ProductionItem[]> {
  return request<ProductionItem[]>("/api/production/items");
}

/** Adds a raw material, or edits one when id is given; returns the whole list. */
export async function saveProductionItem(
  input: { name: string; unit: ProductionUnit },
  id?: number
): Promise<ProductionItem[]> {
  return request<ProductionItem[]>(
    id === undefined ? "/api/production/items" : `/api/production/items/${id}`,
    { method: id === undefined ? "POST" : "PUT", body: JSON.stringify(input) }
  );
}

/** Removes a raw material; returns the whole list. */
export async function deleteProductionItem(id: number): Promise<ProductionItem[]> {
  return request<ProductionItem[]>(`/api/production/items/${id}`, { method: "DELETE" });
}

export async function getProductionSuggestions(): Promise<ProductionSuggestions> {
  return request<ProductionSuggestions>("/api/production/suggestions");
}

/** A member of the store, and what they may do on the Production or the
 *  Expenses page. */
export type MemberAccess = {
  user_id: number;
  name: string;
  email: string;
  picture_url: string | null;
  role: string;
  /** "admin" by address (always has it), "write" (given it), or null. */
  level: "admin" | "write" | null;
};

/** The two pages whose users the CRM admins choose. */
export type AccessPage = "production" | "expenses";

/** The store's members and their access to the page (CRM admins only). */
export async function listPageAccess(page: AccessPage): Promise<MemberAccess[]> {
  return request<MemberAccess[]>(`/api/${page}/access`);
}

/** Lets a member use the page, or stops them; returns the list. */
export async function setPageAccess(
  page: AccessPage,
  userId: number,
  write: boolean
): Promise<MemberAccess[]> {
  return request<MemberAccess[]>(`/api/${page}/access/${userId}`, {
    method: "PUT",
    body: JSON.stringify({ write }),
  });
}

/** A production as a PDF report, made on the server from the Word template. */
export async function getProductionReport(day: string): Promise<Blob> {
  return requestBlob(`/api/production/days/${day}/report`);
}

// ---- Batch production (stores.production_mode = "batch") ----
// An order of so many packets, bought for up front, received in slots.
// Every amount and figure is worked out by the server.

/** Something bought for the whole order: quantity × unit price. The packet
 *  line follows the order's units; a blank quantity costs nothing yet. */
export type RunCost = {
  item: string;
  unit: string | null;
  quantity: number | null;
  unitPrice: number | null;
  followsUnits: boolean;
  amount: number;
};

export type SlotCostBasis = "per_1000_pieces" | "per_packet" | "fixed";

/** A cost of one slot: a rate per 1,000 pieces or per packet, or a typed
 *  amount ("fixed", rate null). */
export type SlotCost = { label: string; basis: SlotCostBasis; rate: number | null; amount: number };

/** One delivery of finished packets. */
export type ProductionSlot = {
  id: number;
  number: number;
  receivedOn: string;
  packets: number;
  pieces: number;
  note: string | null;
  costs: SlotCost[];
  totalCost: number;
  updatedAt: string;
  /** When its invoice was paid, and who marked it; null while due. */
  paidAt: string | null;
  paidBy: string | null;
};

/** A day's Meta ad spend: dollars at a rate, counted in whole taka. */
export type AdCost = {
  id: number;
  onDay: string;
  usd: number;
  rate: number;
  amount: number;
  note: string | null;
  createdBy: string | null;
};

/** A payment from the courier, in taka. */
export type Revenue = {
  id: number;
  onDay: string;
  amount: number;
  note: string | null;
  createdBy: string | null;
};

/** A batch production in the list. */
export type ProductionRunSummary = {
  id: number;
  name: string;
  openedOn: string;
  units: number;
  piecesPerPacket: number;
  slots: number;
  received: number;
  pending: number;
  materialsCost: number;
  slotsCost: number;
  /** Meta ads in taka; part of totalCost. */
  adsCost: number;
  totalCost: number;
  /** Total cost over the packets received so far; null before any arrive. */
  costPerPacket: number | null;
  /** What the courier has paid, and that less the total cost. */
  revenue: number;
  profit: number;
  closed: boolean;
  closedEarly: boolean;
};

export type ProductionRun = ProductionRunSummary & {
  rawKg: number | null;
  rawCost: number;
  /** Filled in on closing; a record only (cost counts all raw bought). */
  rawUsedKg: number | null;
  note: string | null;
  costs: RunCost[];
  slotList: ProductionSlot[];
  piecesReceived: number;
  costPerPiece: number | null;
  closedAt: string | null;
  updatedAt: string;
  adCosts: AdCost[];
  revenues: Revenue[];
  /** Slots' invoices: paid so far, and still due. */
  slotsPaid: number;
  slotsDue: number;
  /** The rate the next ad cost starts from. */
  adRate: number;
};

/** What a new production and a new slot start from. */
export type ProductionRunDefaults = {
  piecesPerPacket: number;
  costs: RunCost[];
  slotCosts: SlotCost[];
};

/** Opening or correcting a production. Decimals go as strings so nothing is
 *  lost to floating point on the way. */
export type ProductionRunInput = {
  name: string;
  openedOn: string;
  units: number;
  piecesPerPacket: number;
  rawKg: string | null;
  rawCost: number;
  costs: {
    item: string;
    unit: string | null;
    quantity: string | null;
    unitPrice: string | null;
    followsUnits: boolean;
  }[];
  note: string | null;
};

export type ProductionSlotInput = {
  receivedOn: string;
  packets: number;
  costs: { label: string; basis: SlotCostBasis; rate: string | null; amount: number | null }[];
  note: string | null;
};

type ApiRunCost = {
  item: string;
  unit: string | null;
  quantity: number | null;
  unit_price: number | null;
  follows_units: boolean;
  amount: number;
};
type ApiSlotCost = { label: string; basis: SlotCostBasis; rate: number | null; amount: number };
type ApiSlot = {
  id: number;
  number: number;
  received_on: string;
  packets: number;
  pieces: number;
  note: string | null;
  costs: ApiSlotCost[];
  total_cost: number;
  updated_at: string;
  paid_at?: string | null;
  paid_by?: string | null;
};
type ApiAdCost = {
  id: number;
  on_day: string;
  usd: number;
  rate: number;
  amount: number;
  note: string | null;
  created_by: string | null;
};
type ApiRevenue = {
  id: number;
  on_day: string;
  amount: number;
  note: string | null;
  created_by: string | null;
};
type ApiRunSummary = {
  id: number;
  name: string;
  opened_on: string;
  units: number;
  pieces_per_packet: number;
  slots: number;
  received: number;
  pending: number;
  materials_cost: number;
  slots_cost: number;
  ads_cost?: number;
  total_cost: number;
  cost_per_packet: number | null;
  revenue?: number;
  profit?: number;
  closed: boolean;
  closed_early: boolean;
};
type ApiRun = ApiRunSummary & {
  raw_kg: number | null;
  raw_cost: number;
  raw_used_kg: number | null;
  note: string | null;
  costs: ApiRunCost[];
  slot_list: ApiSlot[];
  pieces_received: number;
  cost_per_piece: number | null;
  closed_at: string | null;
  updated_at: string;
  ad_costs?: ApiAdCost[];
  revenues?: ApiRevenue[];
  slots_paid?: number;
  slots_due?: number;
  ad_rate?: number;
};

function mapRunCost(c: ApiRunCost): RunCost {
  return {
    item: c.item,
    unit: c.unit,
    quantity: c.quantity,
    unitPrice: c.unit_price,
    followsUnits: c.follows_units,
    amount: c.amount,
  };
}

function mapRunSummary(r: ApiRunSummary): ProductionRunSummary {
  return {
    id: r.id,
    name: r.name,
    openedOn: r.opened_on,
    units: r.units,
    piecesPerPacket: r.pieces_per_packet,
    slots: r.slots,
    received: r.received,
    pending: r.pending,
    materialsCost: r.materials_cost,
    slotsCost: r.slots_cost,
    adsCost: r.ads_cost ?? 0,
    totalCost: r.total_cost,
    costPerPacket: r.cost_per_packet,
    revenue: r.revenue ?? 0,
    profit: r.profit ?? (r.revenue ?? 0) - r.total_cost,
    closed: r.closed,
    closedEarly: r.closed_early,
  };
}

function mapRun(r: ApiRun): ProductionRun {
  return {
    ...mapRunSummary(r),
    rawKg: r.raw_kg,
    rawCost: r.raw_cost,
    rawUsedKg: r.raw_used_kg,
    note: r.note,
    costs: r.costs.map(mapRunCost),
    slotList: r.slot_list.map((s) => ({
      id: s.id,
      number: s.number,
      receivedOn: s.received_on,
      packets: s.packets,
      pieces: s.pieces,
      note: s.note,
      costs: s.costs,
      totalCost: s.total_cost,
      updatedAt: s.updated_at,
      paidAt: s.paid_at ?? null,
      paidBy: s.paid_by ?? null,
    })),
    piecesReceived: r.pieces_received,
    costPerPiece: r.cost_per_piece,
    closedAt: r.closed_at,
    updatedAt: r.updated_at,
    adCosts: (r.ad_costs ?? []).map((a) => ({
      id: a.id,
      onDay: a.on_day,
      usd: a.usd,
      rate: a.rate,
      amount: a.amount,
      note: a.note,
      createdBy: a.created_by,
    })),
    revenues: (r.revenues ?? []).map((v) => ({
      id: v.id,
      onDay: v.on_day,
      amount: v.amount,
      note: v.note,
      createdBy: v.created_by,
    })),
    slotsPaid: r.slots_paid ?? 0,
    slotsDue: r.slots_due ?? r.slots_cost,
    adRate: r.ad_rate ?? 130,
  };
}

function runBody(input: ProductionRunInput) {
  return JSON.stringify({
    name: input.name,
    opened_on: input.openedOn,
    units: input.units,
    pieces_per_packet: input.piecesPerPacket,
    raw_kg: input.rawKg,
    raw_cost: input.rawCost,
    costs: input.costs.map((c) => ({
      item: c.item,
      unit: c.unit,
      quantity: c.quantity,
      unit_price: c.unitPrice,
      follows_units: c.followsUnits,
    })),
    note: input.note,
  });
}

function slotBody(input: ProductionSlotInput) {
  return JSON.stringify({
    received_on: input.receivedOn,
    packets: input.packets,
    costs: input.costs,
    note: input.note,
  });
}

/** Productions opened between start and end (inclusive), newest first; with
 *  open, every production still open whenever it was opened. */
export async function listProductionRuns(
  opts: { start?: string; end?: string; open?: boolean } = {}
): Promise<ProductionRunSummary[]> {
  const q = new URLSearchParams();
  if (opts.start) q.set("start", opts.start);
  if (opts.end) q.set("end", opts.end);
  if (opts.open) q.set("open", "true");
  const rows = await request<ApiRunSummary[]>(`/api/production/runs?${q}`);
  return rows.map(mapRunSummary);
}

export async function getProductionRunDefaults(): Promise<ProductionRunDefaults> {
  const d = await request<{
    pieces_per_packet: number;
    costs: ApiRunCost[];
    slot_costs: ApiSlotCost[];
  }>("/api/production/runs/defaults");
  return {
    piecesPerPacket: d.pieces_per_packet,
    costs: d.costs.map(mapRunCost),
    slotCosts: d.slot_costs,
  };
}

export async function getProductionRun(id: number): Promise<ProductionRun> {
  return mapRun(await request<ApiRun>(`/api/production/runs/${id}`));
}

/** Opens a production, or (with id) corrects an open one. */
export async function saveProductionRun(
  input: ProductionRunInput,
  id?: number
): Promise<ProductionRun> {
  const run = await request<ApiRun>(
    id === undefined ? "/api/production/runs" : `/api/production/runs/${id}`,
    { method: id === undefined ? "POST" : "PUT", body: runBody(input) }
  );
  return mapRun(run);
}

export async function deleteProductionRun(id: number): Promise<void> {
  await requestVoid(`/api/production/runs/${id}`, { method: "DELETE" });
}

/** Receives a slot, or (with slotId) corrects one; returns the production. */
export async function saveProductionSlot(
  runId: number,
  input: ProductionSlotInput,
  slotId?: number
): Promise<ProductionRun> {
  const run = await request<ApiRun>(
    slotId === undefined
      ? `/api/production/runs/${runId}/slots`
      : `/api/production/runs/${runId}/slots/${slotId}`,
    { method: slotId === undefined ? "POST" : "PUT", body: slotBody(input) }
  );
  return mapRun(run);
}

export async function deleteProductionSlot(runId: number, slotId: number): Promise<ProductionRun> {
  return mapRun(
    await request<ApiRun>(`/api/production/runs/${runId}/slots/${slotId}`, { method: "DELETE" })
  );
}

/** Closes the production, recording the raw material used. early: close
 *  with packets still pending (super admin only). */
export async function closeProductionRun(
  id: number,
  input: { rawUsedKg: string | null; early: boolean }
): Promise<ProductionRun> {
  const run = await request<ApiRun>(`/api/production/runs/${id}/close`, {
    method: "POST",
    body: JSON.stringify({ raw_used_kg: input.rawUsedKg, early: input.early }),
  });
  return mapRun(run);
}

/** Opens a closed production again (super admin only). */
export async function reopenProductionRun(id: number): Promise<ProductionRun> {
  return mapRun(await request<ApiRun>(`/api/production/runs/${id}/reopen`, { method: "POST" }));
}

/** A slot as a PDF invoice. */
export async function getProductionSlotInvoice(runId: number, slotId: number): Promise<Blob> {
  return requestBlob(`/api/production/runs/${runId}/slots/${slotId}/invoice`);
}

// ---- Stock (stores.stock_enabled) ----
// Packets in hand: production slots received add them, orders moved to
// History take them (each line × its option's packets), courier returns
// put them back, an admin's correction moves them either way.

export type StockKind = "slot" | "sale" | "return" | "adjust";

export type StockOption = {
  variantId: number;
  name: string;
  /** Packets one of this option holds. */
  stockPackets: number;
  isActive: boolean;
};

export type StockDay = {
  day: string;
  received: number;
  /** Positive: packets that left in orders moved to History that day. */
  sent: number;
  returned: number;
  /** Signed. */
  adjusted: number;
  closing: number;
};

export type StockEntry = {
  id: number;
  kind: StockKind;
  onDay: string;
  /** Signed: + in, − out. */
  packets: number;
  note: string | null;
  variantName: string | null;
  combos: number | null;
  runId: number | null;
  runName: string | null;
  slotNumber: number | null;
  createdBy: string | null;
  createdAt: string;
};

export type StockMonth = {
  onHand: number;
  month: string;
  opening: number;
  received: number;
  sent: number;
  returned: number;
  adjusted: number;
  closing: number;
  /** Newest first; only days that moved. */
  days: StockDay[];
  /** Slots, returns and corrections, newest first. */
  entries: StockEntry[];
  options: StockOption[];
  /** Confirmed orders not yet in History, by option: about to leave. */
  waiting: StockWaiting[];
  waitingPackets: number;
};

export type StockWaiting = {
  /** Null for lines whose option is gone. */
  variantId: number | null;
  name: string;
  stockPackets: number;
  orders: number;
  combos: number;
  packets: number;
};

type ApiStockMonth = {
  on_hand: number;
  month: string;
  opening: number;
  received: number;
  sent: number;
  returned: number;
  adjusted: number;
  closing: number;
  days: StockDay[];
  entries: {
    id: number;
    kind: StockKind;
    on_day: string;
    packets: number;
    note: string | null;
    variant_name: string | null;
    combos: number | null;
    run_id: number | null;
    run_name: string | null;
    slot_number: number | null;
    created_by: string | null;
    created_at: string;
  }[];
  options: { variant_id: number; name: string; stock_packets: number; is_active: boolean }[];
  waiting?: {
    variant_id: number | null;
    name: string;
    stock_packets: number;
    orders: number;
    combos: number;
    packets: number;
  }[];
  waiting_packets?: number;
};

export async function getStock(month: string): Promise<StockMonth> {
  const s = await request<ApiStockMonth>(`/api/stock?month=${encodeURIComponent(month)}`);
  return {
    onHand: s.on_hand,
    month: s.month,
    opening: s.opening,
    received: s.received,
    sent: s.sent,
    returned: s.returned,
    adjusted: s.adjusted,
    closing: s.closing,
    days: s.days,
    entries: s.entries.map((e) => ({
      id: e.id,
      kind: e.kind,
      onDay: e.on_day,
      packets: e.packets,
      note: e.note,
      variantName: e.variant_name,
      combos: e.combos,
      runId: e.run_id,
      runName: e.run_name,
      slotNumber: e.slot_number,
      createdBy: e.created_by,
      createdAt: e.created_at,
    })),
    options: s.options.map((o) => ({
      variantId: o.variant_id,
      name: o.name,
      stockPackets: o.stock_packets,
      isActive: o.is_active,
    })),
    waiting: (s.waiting ?? []).map((w) => ({
      variantId: w.variant_id,
      name: w.name,
      stockPackets: w.stock_packets,
      orders: w.orders,
      combos: w.combos,
      packets: w.packets,
    })),
    waitingPackets: s.waiting_packets ?? 0,
  };
}

/** So many of one option came back from the courier. onDay null: today. */
export async function addStockReturn(input: {
  variantId: number;
  combos: number;
  onDay: string | null;
  note: string;
}): Promise<void> {
  await request<unknown>("/api/stock/returns", {
    method: "POST",
    body: JSON.stringify({
      variant_id: input.variantId,
      combos: input.combos,
      on_day: input.onDay,
      note: input.note || null,
    }),
  });
}

/** A correction with its reason (production admins). */
export async function addStockAdjustment(input: {
  packets: number;
  onDay: string | null;
  note: string;
}): Promise<void> {
  await request<unknown>("/api/stock/adjustments", {
    method: "POST",
    body: JSON.stringify({ packets: input.packets, on_day: input.onDay, note: input.note }),
  });
}

/** Removes a return or a correction (production admins). */
export async function deleteStockEntry(id: number): Promise<void> {
  await requestVoid(`/api/stock/entries/${id}`, { method: "DELETE" });
}

export type StockSyncResult = {
  slotsAdded: number;
  slotsUpdated: number;
  salesAdded: number;
  salesUpdated: number;
  salesRemoved: number;
  unsizedOrders: number;
  onHand: number;
};

/** Fills stock from every slot received and every order in History, and
 *  repairs any drift. Safe to repeat (production admins). */
export async function syncStock(): Promise<StockSyncResult> {
  const r = await request<{
    slots_added: number;
    slots_updated: number;
    sales_added: number;
    sales_updated: number;
    sales_removed: number;
    unsized_orders: number;
    on_hand: number;
  }>("/api/stock/sync", { method: "POST" });
  return {
    slotsAdded: r.slots_added,
    slotsUpdated: r.slots_updated,
    salesAdded: r.sales_added,
    salesUpdated: r.sales_updated,
    salesRemoved: r.sales_removed,
    unsizedOrders: r.unsized_orders,
    onHand: r.on_hand,
  };
}

/** The slot's invoice has been paid (production admins); locks the slot. */
export async function markProductionSlotPaid(
  runId: number,
  slotId: number,
  paid: boolean
): Promise<ProductionRun> {
  return mapRun(
    await request<ApiRun>(`/api/production/runs/${runId}/slots/${slotId}/paid`, {
      method: paid ? "POST" : "DELETE",
    })
  );
}

/** A day's Meta ad spend in dollars (production admins). usd and rate go as
 *  strings so nothing is lost to floating point. */
export async function saveProductionAdCost(
  runId: number,
  input: { onDay: string; usd: string; rate: string; note: string | null },
  id?: number
): Promise<ProductionRun> {
  return mapRun(
    await request<ApiRun>(
      id === undefined
        ? `/api/production/runs/${runId}/ad-costs`
        : `/api/production/runs/${runId}/ad-costs/${id}`,
      {
        method: id === undefined ? "POST" : "PUT",
        body: JSON.stringify({ on_day: input.onDay, usd: input.usd, rate: input.rate, note: input.note }),
      }
    )
  );
}

export async function deleteProductionAdCost(runId: number, id: number): Promise<ProductionRun> {
  return mapRun(
    await request<ApiRun>(`/api/production/runs/${runId}/ad-costs/${id}`, { method: "DELETE" })
  );
}

/** A payment from the courier, in taka (production admins). */
export async function saveProductionRevenue(
  runId: number,
  input: { onDay: string; amount: number; note: string | null },
  id?: number
): Promise<ProductionRun> {
  return mapRun(
    await request<ApiRun>(
      id === undefined
        ? `/api/production/runs/${runId}/revenues`
        : `/api/production/runs/${runId}/revenues/${id}`,
      {
        method: id === undefined ? "POST" : "PUT",
        body: JSON.stringify({ on_day: input.onDay, amount: input.amount, note: input.note }),
      }
    )
  );
}

export async function deleteProductionRevenue(runId: number, id: number): Promise<ProductionRun> {
  return mapRun(
    await request<ApiRun>(`/api/production/runs/${runId}/revenues/${id}`, { method: "DELETE" })
  );
}
