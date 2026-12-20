"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectSearch } from "@/components/ui/select-search";
import {
  resolveUnitPick,
  searchUnitsWithAliases,
} from "@/components/units/unit-picker";
import { cn } from "@/lib/cn";

import type { IngredientItem } from "./edit-forms/ingredient-form";

type Group = { id: number; name: string; itemCount: number };
type Result = { group: Group; added: number; skipped: number };
type UnitPick = { id: number; name: string } | null;
type Row = { ingredientId: number; name: string; quantity: string; unit: UnitPick };

type Props = {
  open: boolean;
  selectedItems: IngredientItem[];
  onClose: () => void;
};

/** "1" plus the article's default unit, or an empty amount without one. */
function initialRow(item: IngredientItem): Row {
  const unit =
    item.defaultUnitId != null && item.defaultUnitName
      ? { id: item.defaultUnitId, name: item.defaultUnitName }
      : null;
  return { ingredientId: item.id, name: item.name, quantity: unit ? "1" : "", unit };
}

/** null = empty, NaN = not a positive number. */
function parseQty(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : NaN;
}

/** Problem with a row's amount, or null when it can be saved. Amount and unit
 *  go together: both set, or both empty (no preset amount). */
function rowError(row: Row): string | null {
  const q = parseQty(row.quantity);
  if (Number.isNaN(q)) return "Menge muss eine Zahl größer 0 sein.";
  if ((q == null) !== (row.unit == null)) {
    return "Menge und Einheit beide angeben oder beide leer lassen.";
  }
  return null;
}

/**
 * Multi-select action in the article list: put the selected articles into an
 * existing staple list ("Standardliste"). Step 1 picks the list; step 2 lists
 * every article with an amount prefilled as 1 of its default unit, editable
 * per row. Articles already in the list are shown but left alone.
 */
export function AddToStapleGroupDialog({ open, selectedItems, onClose }: Props) {
  const [groups, setGroups] = React.useState<Group[] | null>(null);
  const [loadError, setLoadError] = React.useState(false);
  const [group, setGroup] = React.useState<Group | null>(null);
  /** Articles already in the picked group; null while loading. */
  const [present, setPresent] = React.useState<Set<number> | null>(null);
  const [rows, setRows] = React.useState<Row[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<Result | null>(null);

  React.useEffect(() => {
    if (!open) return;
    // Fresh state every time the dialog opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGroup(null);
    setError(null);
    setResult(null);
    setLoadError(false);
    setRows(selectedItems.map(initialRow));
    let cancelled = false;
    fetch("/api/v1/staple-groups", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ groups: Group[] }>) : Promise.reject()))
      .then((data) => {
        if (!cancelled) setGroups(data.groups);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedItems]);

  // Which of the selected articles the picked list already has.
  React.useEffect(() => {
    if (!group) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPresent(null);
    let cancelled = false;
    fetch(`/api/v1/staple-groups/${group.id}`, { cache: "no-store" })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{ items: Array<{ ingredientId: number }> }>)
          : Promise.reject(),
      )
      .then((data) => {
        if (!cancelled) setPresent(new Set(data.items.map((i) => i.ingredientId)));
      })
      .catch(() => {
        // Unknown → treat nothing as present; the server skips duplicates anyway.
        if (!cancelled) setPresent(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [group]);

  const newRows = present ? rows.filter((r) => !present.has(r.ingredientId)) : [];
  const hasRowErrors = newRows.some((r) => rowError(r) != null);

  function patchRow(ingredientId: number, patch: Partial<Row>) {
    setRows((prev) =>
      prev.map((r) => (r.ingredientId === ingredientId ? { ...r, ...patch } : r)),
    );
  }

  async function apply() {
    if (!group || newRows.length === 0 || hasRowErrors) return;
    setSaving(true);
    setError(null);
    try {
      const items = newRows.map((r) => ({
        ingredientId: r.ingredientId,
        quantity: parseQty(r.quantity),
        unitId: r.unit?.id ?? null,
      }));
      const res = await fetch(`/api/v1/staple-groups/${group.id}/items/bulk`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        addedIds?: number[];
        message?: string;
      };
      if (!res.ok) throw new Error(body.message ?? `HTTP ${res.status}`);
      const added = body.addedIds?.length ?? 0;
      // Rows shown as already present plus any the server found meanwhile.
      setResult({ group, added, skipped: rows.length - added });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Hinzufügen fehlgeschlagen.");
    } finally {
      setSaving(false);
    }
  }

  const count = selectedItems.length;

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className={group && !result ? "sm:max-w-xl" : "sm:max-w-md"}>
        <DialogHeader>
          <DialogTitle>
            {group ? `Zu „${group.name}“ hinzufügen` : "Zu Standardliste hinzufügen"}
          </DialogTitle>
          {result ? null : (
            <DialogDescription>
              {group
                ? "Menge und Einheit pro Artikel, vorbelegt mit 1 der Standard-Einheit."
                : `${count} Artikel — in welche Standardliste?`}
            </DialogDescription>
          )}
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          {result ? (
            <p className="text-sm">
              {result.added === 0
                ? `Alle ${result.skipped} waren schon in „${result.group.name}“.`
                : `${result.added} zu „${result.group.name}“ hinzugefügt.` +
                  (result.skipped > 0
                    ? ` ${result.skipped} ${result.skipped === 1 ? "war" : "waren"} schon drin.`
                    : "")}
            </p>
          ) : group ? (
            present == null ? (
              <p className="flex items-center gap-2 text-sm text-[var(--color-muted-fg)]">
                <Loader2 className="size-4 animate-spin" /> Lädt „{group.name}“…
              </p>
            ) : (
              <ul className="-mx-1 flex max-h-[55vh] flex-col divide-y divide-[var(--color-border)] overflow-y-auto px-1">
                {rows.map((row) => {
                  const already = present.has(row.ingredientId);
                  const problem = already ? null : rowError(row);
                  return (
                    <li key={row.ingredientId} className="flex flex-col gap-1 py-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-sm font-medium",
                            already && "text-[var(--color-muted-fg)]",
                          )}
                        >
                          {row.name}
                        </span>
                        {already ? (
                          <span className="shrink-0 text-xs text-[var(--color-muted-fg)]">
                            schon in der Liste
                          </span>
                        ) : (
                          <>
                            <Input
                              value={row.quantity}
                              onChange={(e) =>
                                patchRow(row.ingredientId, { quantity: e.target.value })
                              }
                              inputMode="decimal"
                              aria-label={`Menge ${row.name}`}
                              placeholder="Menge"
                              aria-invalid={problem != null}
                              className="w-20 shrink-0"
                            />
                            <SelectSearch
                              value={row.unit}
                              onChange={(p) =>
                                patchRow(row.ingredientId, { unit: resolveUnitPick(p) })
                              }
                              search={searchUnitsWithAliases}
                              placeholder="Einheit"
                              className="w-36 shrink-0"
                            />
                          </>
                        )}
                      </div>
                      {problem ? (
                        <p className="text-xs text-[var(--color-danger)]">{problem}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )
          ) : loadError ? (
            <p className="text-sm text-[var(--color-danger)]">
              Standardlisten konnten nicht geladen werden.
            </p>
          ) : groups == null ? (
            <p className="flex items-center gap-2 text-sm text-[var(--color-muted-fg)]">
              <Loader2 className="size-4 animate-spin" /> Lädt Standardlisten…
            </p>
          ) : groups.length === 0 ? (
            <p className="text-sm text-[var(--color-muted-fg)]">
              Noch keine Standardliste angelegt.{" "}
              <Link href="/einstellungen/standards" className="underline">
                Standards öffnen
              </Link>
            </p>
          ) : (
            <ul aria-label="Standardliste" className="flex flex-col gap-1">
              {groups.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => setGroup(g)}
                    className="flex w-full items-center justify-between gap-3 rounded-[var(--radius)] border border-[var(--color-border)] px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--color-muted)]"
                  >
                    <span className="font-medium">{g.name}</span>
                    <span className="text-xs text-[var(--color-muted-fg)]">
                      {g.itemCount} Artikel
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error ? (
            <p className="text-sm text-[var(--color-danger)]">{error}</p>
          ) : null}
        </DialogBody>
        <DialogFooter className="gap-2">
          {result ? (
            <>
              <Button variant="outline" asChild>
                <Link href={`/einstellungen/standards/${result.group.id}`}>
                  Liste öffnen
                </Link>
              </Button>
              <Button onClick={onClose}>Fertig</Button>
            </>
          ) : group ? (
            <>
              <Button
                variant="ghost"
                onClick={() => setGroup(null)}
                disabled={saving}
                className="sm:mr-auto"
              >
                <ChevronLeft className="size-4" />
                Andere Liste
              </Button>
              <Button variant="outline" onClick={onClose} disabled={saving}>
                Abbrechen
              </Button>
              <Button
                onClick={apply}
                disabled={saving || present == null || newRows.length === 0 || hasRowErrors}
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                {present == null
                  ? "Hinzufügen"
                  : newRows.length === 0
                    ? "Alle schon drin"
                    : `${newRows.length} hinzufügen`}
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={onClose}>
              Abbrechen
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
