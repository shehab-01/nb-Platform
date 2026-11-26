"use client";

import * as React from "react";
import {
  BadgeCheck,
  FileDown,
  Loader2,
  Megaphone,
  Pencil,
  Plus,
  Trash2,
  Truck,
  Undo2,
} from "lucide-react";
import { dayLabel, dhakaToday, taka } from "@/components/admin/production/format";
import { count, lineAmount, num, rate } from "@/components/admin/production/batch/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  deleteProductionAdCost,
  deleteProductionRevenue,
  markProductionSlotPaid,
  saveProductionAdCost,
  saveProductionRevenue,
  type AdCost,
  type ProductionRun,
  type ProductionSlot,
  type Revenue,
  type SlotCost,
} from "@/lib/api";
import { cn } from "@/lib/utils";

// The money around a batch production: what each slot's maker has been
// paid, the Meta ad spend while it sells, and what the courier pays out.
// Production admins record it, open or closed; everyone on Production sees it.

const fail = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

const USD = /^\d+(\.\d{1,2})?$/;

const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Dhaka",
  });
}

/** "Paid" on a slot that has been paid. */
export function PaidBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
      <BadgeCheck className="size-3" />
      Paid
    </span>
  );
}

// --- Cost, revenue, profit ------------------------------------------------------

/** What the production cost, what came in, and the difference. */
export function ProfitCard({ run }: { run: ProductionRun }) {
  const loss = run.profit < 0;
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle>Cost, revenue and profit</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-0 text-sm">
        <Row label="Bought up front" amount={run.materialsCost} />
        <Row
          label="Slot costs"
          detail={
            run.slotsCost
              ? `${taka(run.slotsPaid)} paid · ${taka(run.slotsDue)} due`
              : undefined
          }
          amount={run.slotsCost}
        />
        <Row
          label="Meta ads"
          detail={run.adCosts.length ? `${run.adCosts.length} ${run.adCosts.length === 1 ? "day" : "entries"}` : undefined}
          amount={run.adsCost}
        />
        <div className="flex justify-between border-t py-2.5 font-semibold">
          <span>Total cost</span>
          <span className="tabular-nums">{taka(run.totalCost)}</span>
        </div>
        <Row
          label="Courier revenue"
          detail={run.revenues.length ? `${run.revenues.length} ${run.revenues.length === 1 ? "payment" : "payments"}` : undefined}
          amount={run.revenue}
        />
        <div
          className={cn(
            "mt-1 flex items-baseline justify-between rounded-lg px-3 py-3 text-base font-semibold",
            loss
              ? "bg-destructive/10 text-destructive"
              : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
          )}
        >
          <span>{loss ? "Loss" : "Profit"}</span>
          <span className="text-xl tabular-nums">
            {loss ? `−${taka(-run.profit)}` : taka(run.profit)}
          </span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Revenue − total cost.</p>
      </CardContent>
    </Card>
  );
}

function Row({ label, detail, amount }: { label: string; detail?: string; amount: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b py-2.5 last:border-b-0">
      <span className="min-w-0">
        {label}
        {detail && <span className="ml-2 text-xs text-muted-foreground">{detail}</span>}
      </span>
      <span className="tabular-nums">{taka(amount)}</span>
    </div>
  );
}

// --- Slot details and payment -------------------------------------------------

export function SlotDetailsDialog({
  run,
  slot,
  admin,
  how,
  invoiceBusy,
  onInvoice,
  onClose,
  onSaved,
}: {
  run: ProductionRun;
  slot: ProductionSlot | null;
  admin: boolean;
  how: (c: SlotCost, packets: number, pieces: number) => string;
  invoiceBusy: boolean;
  onInvoice: (s: ProductionSlot) => void;
  onClose: () => void;
  onSaved: (run: ProductionRun) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => setError(null), [slot?.id]);

  const setPaid = async (paid: boolean) => {
    if (!slot) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await markProductionSlotPaid(run.id, slot.id, paid));
    } catch (err) {
      setError(fail(err, "Could not save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={slot !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {slot && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                Slot {slot.number}
                {slot.paidAt && <PaidBadge />}
              </DialogTitle>
              <DialogDescription>
                {run.name} · received {dayLabel(slot.receivedOn, { weekday: true })}
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-3 gap-3 rounded-lg bg-muted/50 px-4 py-3 text-center">
              <Mini label="Packets" value={count(slot.packets)} />
              <Mini label="Pieces" value={count(slot.pieces)} />
              <Mini label="Pieces / packet" value={count(run.piecesPerPacket)} />
            </div>

            <div className="grid gap-1.5 text-sm">
              {slot.costs.map((c, i) => (
                <div key={i} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    {c.label}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {how(c, slot.packets, slot.pieces)}
                    </span>
                  </span>
                  <span className="tabular-nums">{taka(c.amount)}</span>
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t pt-2 text-base font-semibold">
                <span>Total payable</span>
                <span className="tabular-nums">{taka(slot.totalCost)}</span>
              </div>
            </div>
            {slot.note && <p className="text-sm text-muted-foreground">{slot.note}</p>}

            <div
              className={cn(
                "rounded-lg border px-4 py-3 text-sm",
                slot.paidAt
                  ? "border-emerald-500/40 bg-emerald-500/10"
                  : "border-amber-400/60 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40"
              )}
            >
              {slot.paidAt ? (
                <>
                  <span className="font-semibold">Paid</span> on {when(slot.paidAt)}
                  {slot.paidBy && <> · marked by {slot.paidBy}</>}
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    A paid slot is locked; mark it unpaid to change it.
                  </div>
                </>
              ) : (
                <>
                  <span className="font-semibold">Not paid yet</span> · {taka(slot.totalCost)} due
                </>
              )}
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                variant="outline"
                className="gap-1.5"
                disabled={invoiceBusy}
                onClick={() => onInvoice(slot)}
              >
                {invoiceBusy ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
                Invoice
              </Button>
              {admin &&
                (slot.paidAt ? (
                  <Button variant="ghost" className="gap-1.5" disabled={busy} onClick={() => setPaid(false)}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
                    Mark unpaid
                  </Button>
                ) : (
                  <Button className="gap-1.5" disabled={busy} onClick={() => setPaid(true)}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <BadgeCheck className="size-4" />}
                    Mark as paid · {taka(slot.totalCost)}
                  </Button>
                ))}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
    </div>
  );
}

// --- Meta ads ---------------------------------------------------------------------

export function AdCostsCard({
  run,
  admin,
  onSaved,
}: {
  run: ProductionRun;
  admin: boolean;
  onSaved: (run: ProductionRun) => void;
}) {
  // undefined closed, null a new entry, else the entry being corrected.
  const [editing, setEditing] = React.useState<AdCost | null | undefined>(undefined);
  const totalUsd = run.adCosts.reduce((s, a) => s + a.usd, 0);
  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <Megaphone className="size-4 text-muted-foreground" />
          Meta ads
        </CardTitle>
        {admin && (
          <Button size="sm" className="gap-1.5" onClick={() => setEditing(null)}>
            <Plus className="size-4" />
            Add day
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-0 text-sm">
        {run.adCosts.length === 0 ? (
          <p className="text-muted-foreground">
            No ad spend yet.{admin && " Add each day's spend in dollars while it sells."}
          </p>
        ) : (
          <>
            {run.adCosts.map((a) => (
              <EntryRow
                key={a.id}
                day={a.onDay}
                detail={`${usd(a.usd)} × ${rate(a.rate)}`}
                note={a.note}
                amount={a.amount}
                admin={admin}
                onEdit={() => setEditing(a)}
                onDelete={async () => onSaved(await deleteProductionAdCost(run.id, a.id))}
              />
            ))}
            <div className="flex justify-between border-t pt-2.5 font-semibold">
              <span>
                Total <span className="ml-1 text-xs font-normal text-muted-foreground">{usd(totalUsd)}</span>
              </span>
              <span className="tabular-nums">{taka(run.adsCost)}</span>
            </div>
          </>
        )}
      </CardContent>
      {editing !== undefined && (
        <AdCostDialog
          run={run}
          entry={editing}
          onClose={() => setEditing(undefined)}
          onSaved={(r) => {
            onSaved(r);
            setEditing(undefined);
          }}
        />
      )}
    </Card>
  );
}

function AdCostDialog({
  run,
  entry,
  onClose,
  onSaved,
}: {
  run: ProductionRun;
  entry: AdCost | null;
  onClose: () => void;
  onSaved: (run: ProductionRun) => void;
}) {
  const today = dhakaToday();
  const [day, setDay] = React.useState(entry?.onDay ?? today);
  const [dollars, setDollars] = React.useState(entry ? String(entry.usd) : "");
  const [taRate, setTaRate] = React.useState(String(entry?.rate ?? run.adRate));
  const [note, setNote] = React.useState(entry?.note ?? "");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const d = USD.test(dollars.trim()) ? num(dollars) : null;
  const r = USD.test(taRate.trim()) ? num(taRate) : null;
  const ready = d !== null && d > 0 && r !== null && r > 0 && day <= today;

  const save = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await saveProductionAdCost(
          run.id,
          { onDay: day, usd: dollars.trim(), rate: taRate.trim(), note: note.trim() || null },
          entry?.id
        )
      );
    } catch (err) {
      setError(fail(err, "Could not save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{entry ? "Correct ad spend" : "Add ad spend"}</DialogTitle>
          <DialogDescription>
            In dollars, as Meta bills it; counted in taka at the rate below.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ad-day">Day</Label>
              <Input
                id="ad-day"
                type="date"
                value={day}
                max={today}
                onChange={(e) => setDay(e.target.value || today)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ad-usd">Spent ($)</Label>
              <Input
                id="ad-usd"
                inputMode="decimal"
                autoFocus
                placeholder="0.00"
                value={dollars}
                onChange={(e) => setDollars(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ad-rate">৳ per $1</Label>
              <Input
                id="ad-rate"
                inputMode="decimal"
                value={taRate}
                onChange={(e) => setTaRate(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ad-note">Note (optional)</Label>
              <Input
                id="ad-note"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
          <div className="rounded-lg bg-muted/60 px-4 py-3 text-sm">
            {d !== null && r !== null && d > 0 ? (
              <>
                {usd(d)} × {rate(r)} = <span className="font-semibold">{taka(lineAmount(d, r))}</span>
              </>
            ) : (
              <span className="text-muted-foreground">Type what was spent.</span>
            )}
          </div>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !ready} onClick={save} className="gap-1.5">
            {busy && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Courier revenue ------------------------------------------------------------

export function RevenuesCard({
  run,
  admin,
  onSaved,
}: {
  run: ProductionRun;
  admin: boolean;
  onSaved: (run: ProductionRun) => void;
}) {
  const [editing, setEditing] = React.useState<Revenue | null | undefined>(undefined);
  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <Truck className="size-4 text-muted-foreground" />
          Courier revenue
        </CardTitle>
        {admin && (
          <Button size="sm" className="gap-1.5" onClick={() => setEditing(null)}>
            <Plus className="size-4" />
            Add payment
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-0 text-sm">
        {run.revenues.length === 0 ? (
          <p className="text-muted-foreground">
            Nothing received yet.{admin && " Add each payout the courier makes after delivery."}
          </p>
        ) : (
          <>
            {run.revenues.map((v) => (
              <EntryRow
                key={v.id}
                day={v.onDay}
                note={v.note}
                amount={v.amount}
                admin={admin}
                onEdit={() => setEditing(v)}
                onDelete={async () => onSaved(await deleteProductionRevenue(run.id, v.id))}
              />
            ))}
            <div className="flex justify-between border-t pt-2.5 font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{taka(run.revenue)}</span>
            </div>
          </>
        )}
      </CardContent>
      {editing !== undefined && (
        <RevenueDialog
          run={run}
          entry={editing}
          onClose={() => setEditing(undefined)}
          onSaved={(r) => {
            onSaved(r);
            setEditing(undefined);
          }}
        />
      )}
    </Card>
  );
}

function RevenueDialog({
  run,
  entry,
  onClose,
  onSaved,
}: {
  run: ProductionRun;
  entry: Revenue | null;
  onClose: () => void;
  onSaved: (run: ProductionRun) => void;
}) {
  const today = dhakaToday();
  const [day, setDay] = React.useState(entry?.onDay ?? today);
  const [amount, setAmount] = React.useState(entry ? String(entry.amount) : "");
  const [note, setNote] = React.useState(entry?.note ?? "");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const n = /^\d+$/.test(amount.trim()) ? Number(amount.trim()) : 0;
  const ready = n > 0 && day <= today;

  const save = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await saveProductionRevenue(
          run.id,
          { onDay: day, amount: n, note: note.trim() || null },
          entry?.id
        )
      );
    } catch (err) {
      setError(fail(err, "Could not save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{entry ? "Correct payment" : "Courier payment"}</DialogTitle>
          <DialogDescription>What the courier paid out for this production&rsquo;s parcels.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="rev-day">Day</Label>
              <Input
                id="rev-day"
                type="date"
                value={day}
                max={today}
                onChange={(e) => setDay(e.target.value || today)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rev-amount">Amount (৳)</Label>
              <Input
                id="rev-amount"
                inputMode="numeric"
                autoFocus
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rev-note">Note (optional)</Label>
            <Input
              id="rev-note"
              maxLength={200}
              placeholder="Pathao payout, invoice no…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !ready} onClick={save} className="gap-1.5">
            {busy && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Shared ----------------------------------------------------------------------

function EntryRow({
  day,
  detail,
  note,
  amount,
  admin,
  onEdit,
  onDelete,
}: {
  day: string;
  detail?: string;
  note: string | null;
  amount: number;
  admin: boolean;
  onEdit: () => void;
  onDelete: () => Promise<void>;
}) {
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  return (
    <div className="border-b py-2 last:border-b-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="tabular-nums">{dayLabel(day, { year: false, weekday: true })}</span>
          {detail && <span className="ml-2 text-xs text-muted-foreground">{detail}</span>}
          {note && <div className="truncate text-xs text-muted-foreground">{note}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="tabular-nums">{taka(amount)}</span>
          {admin && !confirming && (
            <>
              <Button variant="ghost" size="icon" className="size-7" aria-label="Edit" onClick={onEdit}>
                <Pencil className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label="Delete"
                onClick={() => setConfirming(true)}
              >
                <Trash2 className="size-3.5 text-destructive" />
              </Button>
            </>
          )}
        </div>
      </div>
      {confirming && (
        <div className="mt-1.5 flex items-center justify-end gap-2 text-xs">
          {error && <span className="text-destructive">{error}</span>}
          <span className="text-muted-foreground">Delete this entry?</span>
          <Button variant="outline" size="sm" className="h-7" onClick={() => setConfirming(false)}>
            Keep
          </Button>
          <Button
            variant="destructive"
            size="sm"
            className="h-7 gap-1"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onDelete();
              } catch (err) {
                setError(fail(err, "Could not delete"));
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="size-3 animate-spin" />}
            Delete
          </Button>
        </div>
      )}
    </div>
  );
}
