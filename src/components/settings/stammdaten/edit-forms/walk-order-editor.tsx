"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  CornerDownRight,
  GripVertical,
  MoveVertical,
  RotateCcw,
} from "lucide-react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { Button } from "@/components/ui/button";
import { SelectSearch } from "@/components/ui/select-search";
import { cn } from "@/lib/cn";
import type { WalkRelation } from "@/lib/shopping/learned-order";

export type WalkOrderItem = {
  ingredientId: number;
  name: string;
  categoryName: string | null;
  /** What the learned order says about the article (absent for articles
   *  added in the editor): see `computeWalkOrder`. */
  stats?: {
    strength: number;
    evidence: number;
    relation: WalkRelation | null;
    tie: boolean;
  };
};

const RELATION_LABEL: Record<WalkRelation, string> = {
  observed: "zusammen gekauft",
  category: "nach Kategorie",
  inferred: "abgeleitet",
};

/** Moves the item at `from` to just behind the item at `after` (-1 = to the
 *  front). Indices refer to the list before the move. */
export function moveBehind<T>(list: T[], from: number, after: number): T[] {
  if (from === after) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  const at = after < from ? after + 1 : after;
  next.splice(at, 0, item);
  return next;
}

/**
 * The store's walking order as an editable list ("Laufweg" tab). Three ways
 * to move an article: drag it by the handle, step it with the arrows, or tap
 * its move button and then the article it belongs behind — the one that
 * works on a phone for a long list. Every change reports the article that
 * was moved: only those get placed by the saved correction.
 */
export function WalkOrderEditor({
  items,
  original,
  moved,
  correctedAt,
  dirty,
  onChange,
  onReset,
}: {
  items: WalkOrderItem[];
  /** The order as loaded — neighbour relations only hold where unchanged. */
  original: WalkOrderItem[];
  moved: ReadonlySet<number>;
  correctedAt: number | null;
  dirty: boolean;
  onChange: (next: WalkOrderItem[], movedId: number) => void;
  onReset: () => void;
}) {
  const originalPrev = React.useMemo(
    () =>
      new Map(
        original.map((item, i) => [
          item.ingredientId,
          i > 0 ? original[i - 1].ingredientId : null,
        ]),
      ),
    [original],
  );
  const [picked, setPicked] = React.useState<number | null>(null);
  const pickedIndex =
    picked == null ? -1 : items.findIndex((i) => i.ingredientId === picked);
  const pickedItem = pickedIndex >= 0 ? items[pickedIndex] : null;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = items.findIndex((i) => i.ingredientId === active.id);
    const to = items.findIndex((i) => i.ingredientId === over.id);
    if (from === -1 || to === -1) return;
    onChange(arrayMove(items, from, to), Number(active.id));
  }

  function step(index: number, offset: -1 | 1) {
    const j = index + offset;
    if (j < 0 || j >= items.length) return;
    onChange(arrayMove(items, index, j), items[index].ingredientId);
  }

  function placePickedBehind(after: number) {
    if (pickedIndex < 0) return;
    onChange(moveBehind(items, pickedIndex, after), items[pickedIndex].ingredientId);
    setPicked(null);
  }

  const searchArticles = React.useCallback(
    async (q: string) => {
      const res = await fetch(
        `/api/v1/ingredients/manage?q=${encodeURIComponent(q)}`,
      );
      if (!res.ok) return [];
      const body = (await res.json()) as {
        items: Array<{
          id: number;
          name: string;
          defaultCategoryName: string | null;
        }>;
      };
      const taken = new Set(items.map((i) => i.ingredientId));
      return body.items
        .filter((a) => !taken.has(a.id))
        .map((a) => ({
          id: a.id,
          name: a.name,
          detail: a.defaultCategoryName ?? undefined,
        }));
    },
    [items],
  );

  function addArticle(
    next: { id: number; name: string; detail?: string } | null,
  ) {
    if (!next || items.some((i) => i.ingredientId === next.id)) return;
    onChange(
      [
        ...items,
        { ingredientId: next.id, name: next.name, categoryName: next.detail ?? null },
      ],
      next.id,
    );
    // Picked right away: the next tap puts it where it belongs.
    setPicked(next.id);
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-[var(--color-muted-fg)]">
        In dieser Reihenfolge sortiert die Einkaufsliste die Artikel in diesem
        Markt. Sie wird aus euren Einkäufen gelernt. Was du hier korrigierst,
        gilt ab dem Speichern als neuer Ausgangspunkt, und spätere Einkäufe
        verfeinern die Reihenfolge weiter.
        {correctedAt != null ? (
          <> Zuletzt korrigiert am {formatDate(correctedAt)}.</>
        ) : null}
      </p>
      <p className="text-xs text-[var(--color-muted-fg)]">
        Gespeichert werden nur die Artikel, die du verschiebst. Ihre Position
        gilt dann gegenüber allen anderen. Was du nicht anfasst, bleibt offen
        und wird weiter gelernt. Pro Artikel steht der <strong>Wert</strong>{" "}
        (0 = vorne, 100 = hinten), die Zahl der <strong>Belege</strong>{" "}
        (Vergleiche mit anderen Artikeln) und woher die Reihenfolge zum Artikel
        davor kommt: zusammen gekauft, nach Kategorie oder nur abgeleitet.{" "}
        <span className="text-[var(--color-warning)]">≈ Gleichstand</span>{" "}
        heißt: Das Modell kann die beiden kaum unterscheiden.
      </p>

      {pickedItem ? (
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-[var(--radius)] border border-[var(--color-accent)] bg-[var(--color-bg)] px-3 py-2 text-sm shadow-sm">
          <span className="flex-1">
            <strong>{pickedItem.name}</strong> verschieben: tippe auf den
            Artikel, hinter den es gehört.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => placePickedBehind(-1)}
            disabled={pickedIndex === 0}
          >
            Ganz nach vorne
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setPicked(null)}
          >
            Abbrechen
          </Button>
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="rounded-[var(--radius)] border border-dashed border-[var(--color-border)] px-3 py-4 text-sm text-[var(--color-muted-fg)]">
          Für diesen Markt wurde noch keine Reihenfolge gelernt. Sie entsteht
          beim Abhaken mit diesem Markt als Filter. Du kannst sie auch hier
          anlegen, indem du unten Artikel hinzufügst.
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={items.map((i) => i.ingredientId)}
            strategy={verticalListSortingStrategy}
          >
            <ol className="flex flex-col divide-y divide-[var(--color-border)] overflow-hidden rounded-[var(--radius)] border border-[var(--color-border)]">
              {items.map((item, idx) => (
                <WalkOrderRow
                  key={item.ingredientId}
                  item={item}
                  index={idx}
                  total={items.length}
                  pickMode={pickedItem != null}
                  isPicked={item.ingredientId === picked}
                  moved={moved.has(item.ingredientId)}
                  // The relation to the previous article only holds while
                  // that is still the article it was computed against.
                  relationValid={
                    idx > 0 &&
                    originalPrev.get(item.ingredientId) ===
                      items[idx - 1].ingredientId
                  }
                  onPick={() =>
                    setPicked((p) =>
                      p === item.ingredientId ? null : item.ingredientId,
                    )
                  }
                  onPlaceBehind={() => placePickedBehind(idx)}
                  onMoveUp={() => step(idx, -1)}
                  onMoveDown={() => step(idx, 1)}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      <div className="flex flex-col gap-2">
        <SelectSearch
          value={null}
          onChange={addArticle}
          search={searchArticles}
          placeholder="Artikel hinzufügen…"
        />
        {dirty ? (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={onReset}>
              <RotateCcw className="size-4" />
              Änderungen verwerfen
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function WalkOrderRow({
  item,
  index,
  total,
  pickMode,
  isPicked,
  moved,
  relationValid,
  onPick,
  onPlaceBehind,
  onMoveUp,
  onMoveDown,
}: {
  item: WalkOrderItem;
  index: number;
  total: number;
  pickMode: boolean;
  isPicked: boolean;
  moved: boolean;
  relationValid: boolean;
  onPick: () => void;
  onPlaceBehind: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.ingredientId, disabled: pickMode });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const label = (
    <>
      <span className="w-7 shrink-0 text-xs tabular-nums text-[var(--color-muted-fg)]">
        {index + 1}.
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">
          {item.name}
          {item.categoryName ? (
            <span className="ml-2 text-xs text-[var(--color-muted-fg)]">
              {item.categoryName}
            </span>
          ) : null}
        </span>
        <WalkStats item={item} moved={moved} relationValid={relationValid} />
      </span>
    </>
  );
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex items-center gap-1 bg-[var(--color-bg)] px-3 py-1.5",
        isDragging && "relative z-10 shadow-lg",
        isPicked && "bg-[var(--color-muted)]",
      )}
    >
      {pickMode && !isPicked ? (
        // In pick mode the whole row is the drop target.
        <button
          type="button"
          onClick={onPlaceBehind}
          aria-label={`Hinter ${item.name} einsortieren`}
          className="-mx-1 flex min-h-9 flex-1 items-center gap-1 rounded-md px-1 text-left hover:bg-[var(--color-muted)]"
        >
          <CornerDownRight className="size-4 shrink-0 text-[var(--color-muted-fg)]" />
          {label}
        </button>
      ) : (
        <>
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`${item.name} per Drag-and-Drop verschieben`}
            className="-ml-1 inline-flex h-7 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-[var(--color-muted-fg)] hover:bg-[var(--color-muted)] active:cursor-grabbing"
          >
            <GripVertical className="size-4" />
          </button>
          {label}
          <Button
            type="button"
            variant={isPicked ? "secondary" : "ghost"}
            size="sm"
            className="w-9 px-0"
            onClick={onPick}
            aria-pressed={isPicked}
            aria-label={`${item.name} an eine andere Stelle verschieben`}
            title="Verschieben: danach den Artikel antippen, hinter den es gehört"
          >
            <MoveVertical className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-9 px-0"
            onClick={onMoveUp}
            disabled={index === 0 || isPicked}
            aria-label={`${item.name} eine Position nach oben verschieben`}
            title="Nach oben"
          >
            <ArrowUp className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-9 px-0"
            onClick={onMoveDown}
            disabled={index === total - 1 || isPicked}
            aria-label={`${item.name} eine Position nach unten verschieben`}
            title="Nach unten"
          >
            <ArrowDown className="size-4" />
          </Button>
        </>
      )}
    </li>
  );
}

function WalkStats({
  item,
  moved,
  relationValid,
}: {
  item: WalkOrderItem;
  moved: boolean;
  relationValid: boolean;
}) {
  const { stats } = item;
  const parts: React.ReactNode[] = [];
  if (moved) {
    parts.push(
      <span key="moved" className="font-medium text-[var(--color-accent)]">
        verschoben
      </span>,
    );
  }
  if (stats) {
    parts.push(
      <span key="value">Wert {Math.round(stats.strength * 100)}</span>,
      <span key="evidence">
        {stats.evidence} {stats.evidence === 1 ? "Beleg" : "Belege"}
      </span>,
    );
    if (relationValid && stats.relation) {
      parts.push(<span key="relation">{RELATION_LABEL[stats.relation]}</span>);
      if (stats.tie) {
        parts.push(
          <span key="tie" className="text-[var(--color-warning)]">
            ≈ Gleichstand
          </span>,
        );
      }
    }
  } else if (!moved) {
    parts.push(<span key="new">neu</span>);
  }
  if (parts.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-x-1.5 text-[11px] leading-4 text-[var(--color-muted-fg)]">
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <span aria-hidden>·</span> : null}
          {p}
        </React.Fragment>
      ))}
    </span>
  );
}

function formatDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString("de-DE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
