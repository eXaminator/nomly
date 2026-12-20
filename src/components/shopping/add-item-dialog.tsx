"use client";

import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { Button } from "@/components/ui/button";
import { type ComboboxItem } from "@/components/ui/combobox";
import { UnitSelect } from "./unit-select";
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
import { Label } from "@/components/ui/label";
import { useScrollLockBypass } from "@/lib/use-scroll-lock-bypass";
import {
  CreateArticleDialog,
  type CreatedArticle,
} from "@/components/ingredients/create-article-dialog";
import type { AutocompleteHit } from "@/lib/shopping/items";
import { addItem, autocomplete } from "./api";

type Props = {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
};

async function searchUnits(query: string): Promise<ComboboxItem[]> {
  const res = await fetch(`/api/v1/units?q=${encodeURIComponent(query)}`, {
    cache: "no-store",
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { items: Array<{ id: number; name: string }> };
  return data.items.map((u) => ({ id: u.id, name: u.name }));
}

function articleDefaultUnit(hit: AutocompleteHit | null): ComboboxItem | null {
  return hit?.defaultUnitId != null && hit.defaultUnitName
    ? { id: hit.defaultUnitId, name: hit.defaultUnitName }
    : null;
}

export function AddItemDialog({ open, onClose, onAdded }: Props) {
  const [query, setQuery] = React.useState("");
  const [note, setNote] = React.useState("");
  const [quantity, setQuantity] = React.useState("1");
  const [unit, setUnit] = React.useState<ComboboxItem | null>(null);
  // The user picked a unit by hand — stop auto-defaulting it from the article.
  const [unitTouched, setUnitTouched] = React.useState(false);
  const [stueckFallback, setStueckFallback] = React.useState<ComboboxItem | null>(
    null,
  );
  const [hits, setHits] = React.useState<AutocompleteHit[]>([]);
  // The suggestion the user picked; cleared as soon as the name is edited.
  const [selected, setSelected] = React.useState<AutocompleteHit | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  // Whether the suggestion popover is open (anchored under the name field).
  const [suggestOpen, setSuggestOpen] = React.useState(false);
  const nameRef = React.useRef<HTMLInputElement>(null);
  const quantityRef = React.useRef<HTMLInputElement>(null);
  // The dialog's `react-remove-scroll` kills touch/wheel scrolling on this
  // portaled suggestion list; let it scroll natively again (mirrors
  // select-search). Callback ref so the listeners attach when the list mounts.
  const suggestListCallbackRef = useScrollLockBypass<HTMLUListElement>();

  React.useEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuery("");
      setNote("");
      setQuantity("1");
      setUnit(null);
      setUnitTouched(false);
      setHits([]);
      setSelected(null);
      setError(null);
      setCreateOpen(false);
      setSuggestOpen(false);
    }
  }, [open]);


  // Fetch the generic "Stück" fallback once per open — used for brand-new
  // articles (which have no own default unit) and when no hit is selected yet.
  React.useEffect(() => {
    if (!open || stueckFallback != null) return;
    let cancelled = false;
    void (async () => {
      const units = await searchUnits("Stück");
      const hit = units.find((u) => u.name === "Stück") ?? units[0] ?? null;
      if (!cancelled && hit) setStueckFallback(hit);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, stueckFallback]);

  function parsedQuantity(): number | null {
    const trimmed = quantity.trim().replace(",", ".");
    if (trimmed.length === 0) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  const reqCounter = React.useRef(0);
  React.useEffect(() => {
    if (!open) return;
    if (query.trim().length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHits([]);
      return;
    }
    const reqId = ++reqCounter.current;
    const handle = setTimeout(async () => {
      try {
        const res = await autocomplete(query.trim());
        if (reqCounter.current === reqId) setHits(res);
      } catch {
        // ignore
      }
    }, 150);
    return () => clearTimeout(handle);
  }, [query, open]);

  // The article an add would use: the picked suggestion, else the top hit.
  const target: AutocompleteHit | null = selected ?? hits[0] ?? null;
  // The unit field defaults (during render, no effect) to that article's
  // default until the user touches it, falling back to "Stück".
  const displayedUnit = unitTouched
    ? unit
    : (articleDefaultUnit(target) ?? stueckFallback);

  /** The unit to persist when adding `hit`: the user's manual choice wins,
   *  otherwise the article's own default (or the Stück fallback). */
  function effectiveUnitFor(hit: AutocompleteHit | null): ComboboxItem | null {
    if (unitTouched) return unit;
    return articleDefaultUnit(hit) ?? stueckFallback;
  }

  /** Picking a suggestion selects the article (the button adds it): the name
   *  becomes the article's, the unit switches to its default unit where it has
   *  one, and focus moves on to the amount. */
  function selectHit(hit: AutocompleteHit) {
    setSelected(hit);
    setQuery(hit.name);
    setSuggestOpen(false);
    if (articleDefaultUnit(hit) != null) setUnitTouched(false);
    quantityRef.current?.focus();
    quantityRef.current?.select();
  }

  async function pickExisting(hit: AutocompleteHit) {
    setBusy(true);
    setError(null);
    try {
      await addItem({
        ingredientId: hit.id,
        quantity: parsedQuantity(),
        unitId: effectiveUnitFor(hit)?.id ?? null,
        note: note.trim().length > 0 ? note.trim() : undefined,
      });
      onAdded();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fehler");
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    if (target != null) {
      void pickExisting(target);
    } else {
      openCreateDialog();
    }
  }

  function openCreateDialog() {
    if (query.trim().length === 0) return;
    setSuggestOpen(false);
    setCreateOpen(true);
  }

  async function handleCreated(article: CreatedArticle) {
    setCreateOpen(false);
    setBusy(true);
    setError(null);
    try {
      await addItem({
        ingredientId: article.id,
        quantity: parsedQuantity(),
        // New articles have no own default unit yet → Stück (unless overridden).
        unitId: (unitTouched ? unit : stueckFallback)?.id ?? null,
        note: note.trim().length > 0 ? note.trim() : undefined,
      });
      onAdded();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fehler");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => (!v && !busy ? onClose() : undefined)}>
      <DialogContent
        // Radix focuses the first tabbable element on open; adding starts
        // with the name, so focus that instead.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          nameRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Artikel hinzufügen</DialogTitle>
          <DialogDescription>
            Tipp den Namen und wähl einen vorgeschlagenen Artikel — die Einheit
            wechselt auf seine Standard-Einheit. Findet sich nichts, legst du
            einen neuen Artikel an.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-name">Name</Label>
            <Popover.Root
              open={suggestOpen && query.trim().length > 0}
              onOpenChange={setSuggestOpen}
            >
              <Popover.Anchor asChild>
                <Input
                  id="add-name"
                  ref={nameRef}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSelected(null);
                    setSuggestOpen(true);
                  }}
                  onFocus={() => setSuggestOpen(true)}
                  placeholder="z. B. Toilettenpapier"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
              </Popover.Anchor>
              <Popover.Portal>
                <Popover.Content
                  align="start"
                  sideOffset={4}
                  // Keep focus (and the keyboard) in the input so typing
                  // continues while the suggestions float above the form.
                  onOpenAutoFocus={(e) => e.preventDefault()}
                  className="z-50 w-[var(--radix-popover-trigger-width)] min-w-[12rem] overflow-hidden rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-card)] shadow-lg"
                >
                  {hits.length > 0 ? (
                    <ul
                      ref={suggestListCallbackRef}
                      className="flex max-h-60 flex-col divide-y divide-[var(--color-border)] overflow-y-auto overscroll-contain"
                    >
                      {hits.map((h) => (
                        <li key={`${h.kind}:${h.id}`}>
                          <button
                            type="button"
                            // onMouseDown (fires before the input's blur) +
                            // preventDefault keeps the tap from closing the
                            // popover before it registers.
                            onMouseDown={(e) => {
                              e.preventDefault();
                              selectHit(h);
                            }}
                            disabled={busy}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--color-muted)] focus-visible:outline-none focus-visible:bg-[var(--color-muted)]"
                          >
                            <span className="flex flex-col">
                              <span className="font-medium">{h.name}</span>
                              {h.matchedAlias ? (
                                <span className="text-xs text-[var(--color-muted-fg)]">
                                  Alias: {h.matchedAlias}
                                </span>
                              ) : null}
                            </span>
                            <span className="text-xs uppercase tracking-wider text-[var(--color-muted-fg)]">
                              Artikel
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        openCreateDialog();
                      }}
                      className="block w-full px-3 py-2 text-left text-sm text-[var(--color-muted-fg)] hover:bg-[var(--color-muted)]"
                    >
                      Kein Treffer — „{query.trim()}“ als neuen Artikel anlegen.
                    </button>
                  )}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>
          {/* The unit takes the remaining width so long names stay legible. */}
          <div className="flex items-end gap-3">
            <div className="flex w-20 shrink-0 flex-col gap-2">
              <Label htmlFor="add-quantity">Menge</Label>
              <Input
                id="add-quantity"
                ref={quantityRef}
                type="text"
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && query.trim().length > 0) {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder="1"
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Label>Einheit</Label>
              <UnitSelect
                value={displayedUnit}
                onChange={(u) => {
                  setUnit(u);
                  setUnitTouched(true);
                }}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-note">Kommentar (optional)</Label>
            <Input
              id="add-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="z. B. die große Packung"
            />
          </div>
          {error ? (
            <p className="text-sm text-[var(--color-danger)]">{error}</p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </Button>
          <Button
            onClick={submit}
            disabled={busy || query.trim().length === 0}
          >
            {busy ? "Speichert…" : target != null ? "Hinzufügen" : "Neu anlegen…"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <CreateArticleDialog
        open={createOpen}
        initialName={query.trim()}
        onClose={() => setCreateOpen(false)}
        onCreated={handleCreated}
      />
    </Dialog>
  );
}
