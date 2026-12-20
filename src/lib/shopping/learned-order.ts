/**
 * Learned walking order per supermarket.
 *
 * Every check-off with a store filter active leaves an `ingredient_purchase`
 * row carrying that store (and who checked it off). Read in time order, those
 * rows are the sequence in which the store was walked. This module turns that
 * history into a score per ingredient and per category (0 = picked first,
 * 1 = picked last) which the shopping list can sort by.
 *
 * Model — pairwise, so partial walks chain into one order:
 *   - Rows are split into trips at gaps longer than {@link TRIP_GAP_SECONDS}.
 *     A trip keeps one row per ingredient (the latest) and needs ≥ 2 rows to
 *     say anything about order. Only the newest {@link MAX_TRIPS} count.
 *   - Every pair in a trip is an observation "X was picked before Y", weighted
 *     {@link DECAY}^k for trip k (0 = newest). The decay runs per trip, not
 *     per person, so a trip two people shopped ages the history once.
 *   - A pair checked off by two different people counts only
 *     {@link CROSS_PERSON_WEIGHT}: when two shop together, one may still be
 *     at the shelf for X while the other already ticks off Y further on. A
 *     one-person observation of the same pair outweighs it until it is about
 *     log(CROSS_PERSON_WEIGHT)/log(DECAY) trips older; with no other evidence
 *     the cross-person pair still decides.
 *   - All observations are fitted to one Bradley–Terry ranking (strength θ;
 *     P(X before Y) = θX / (θX + θY)). Unlike an item's average position, this
 *     only compares what was actually seen together, so a partial walk ("half
 *     the store") doesn't pin its first item to the front, and an article
 *     missing from recent trips keeps its place between its old neighbours.
 *   - A weak prior (a virtual opponent of strength 1, worth
 *     {@link PRIOR_SHARE} of the article's own observation weight) keeps the
 *     fit finite and settles articles with no connection to the rest. It
 *     scales with the article's own weight, so a faded article isn't pulled
 *     to the middle more than a fresh one.
 *   - Scores are ranks spread over 0..1. Emitted only with at least
 *     {@link MIN_INGREDIENT_EVIDENCE} observed pairs — a count, not a weight:
 *     the decay decides how much old evidence counts, not whether it exists.
 *   - Categories get the same fit over pairs of articles from different
 *     categories, so they can place articles never bought at this store yet.
 *   - Articles never seen together have no pair, so the fit alone can only
 *     guess their order (often a tie). Where their categories differ, a weak
 *     hint ({@link CATEGORY_HINT_WEIGHT} per pair) in the direction of the
 *     category order breaks it. The category order is fitted the same way
 *     one level up: observed category pairs, with the store's configured
 *     category order as the hint for categories never seen together. Any
 *     real observation outweighs a hint; hints never count as evidence.
 *   - A hand correction ({@link WalkCorrection}, the store's "Laufweg" tab)
 *     is one more walk in the same timeline, worth {@link CORRECTION_WEIGHT}
 *     trips — but only for the articles the user moved: each moved article
 *     is placed against every other article of the list. Pairs of two
 *     untouched articles get nothing from it, so a guessed order among them
 *     isn't cemented. Older observations involving a moved article are
 *     discounted by {@link SUPERSEDED_FACTOR}, so the correction is its new
 *     starting point. Later trips decay it like any other walk: one or two
 *     trips that disagree don't overturn it, a few consistent ones do.
 *
 * Pure — the DB loader lives in `learned-order-db.ts`. Recomputed from rows
 * on every page load, so an undone check (which retracts its purchase row)
 * simply drops out.
 */

export const TRIP_GAP_SECONDS = 3 * 60 * 60;
export const DECAY = 0.7;
export const MAX_TRIPS = 20;
export const WINDOW_SECONDS = 365 * 24 * 60 * 60;
/** Weight factor of a pair checked off by two different people. */
export const CROSS_PERSON_WEIGHT = 0.2;
/** Prior weight relative to an article's own total observation weight. */
export const PRIOR_SHARE = 0.05;
/** Minimum number of observed pairs for an ingredient score. */
export const MIN_INGREDIENT_EVIDENCE = 2;
/** Minimum number of observed cross-category pairs for a category score. */
export const MIN_CATEGORY_EVIDENCE = 3;
/** Weight of a hand-corrected order relative to one real trip of the same
 *  age: two newer trips that disagree on a pair don't flip it, three do. */
export const CORRECTION_WEIGHT = 4;
/** Extra weight factor of older observations (trips and corrections) that
 *  involve an article a later correction moved. */
export const SUPERSEDED_FACTOR = 0.25;
/** How many of a store's newest corrections the loader feeds in. */
export const MAX_CORRECTIONS = 10;
/** Weight of a category hint between two articles never seen together. */
export const CATEGORY_HINT_WEIGHT = 0.1;
/** Below this probability of the shown order, two neighbours count as tied. */
export const TIE_PROBABILITY = 0.55;

const MAX_ITERATIONS = 300;
/** Converged when no log-strength moves by more than this in one step. */
const TOLERANCE = 1e-5;
const MAX_REFINE_PASSES = 20;
const EPSILON = 1e-9;

export type LearnedOrder = {
  ingredients: Array<{ ingredientId: number; score: number }>;
  categories: Array<{ categoryId: number; score: number }>;
};

export type PurchaseRow = {
  /** Row id — breaks ties between check-offs stamped in the same second. */
  id: number;
  ingredientId: number;
  /** The ingredient's *current* default category. */
  categoryId: number | null;
  purchasedAt: number;
  /** Who checked it off; null/absent when unknown (counts as one person). */
  userId?: string | null;
};

/** A hand-corrected walking order for one store, saved at `createdAt`. */
export type WalkCorrection = {
  createdAt: number;
  /** The list as saved, in walking order, each article with its *current*
   *  default category; `moved` marks the ones the user actually placed. */
  items: Array<{
    ingredientId: number;
    categoryId: number | null;
    moved: boolean;
  }>;
};

/** Weighted "before" observations: `before.get(a).get(b)` = weight of a < b. */
class PairGraph {
  readonly before = new Map<number, Map<number, number>>();
  /** Unweighted number of observed pairs per node (the evidence). */
  readonly count = new Map<number, number>();

  add(a: number, b: number, weight: number) {
    let row = this.before.get(a);
    if (!row) this.before.set(a, (row = new Map()));
    row.set(b, (row.get(b) ?? 0) + weight);
    if (!this.before.has(b)) this.before.set(b, new Map());
    this.count.set(a, (this.count.get(a) ?? 0) + 1);
    this.count.set(b, (this.count.get(b) ?? 0) + 1);
  }
}

/** Splits time-ordered rows into trips (one row per ingredient, latest wins). */
function splitTrips(sorted: PurchaseRow[]): PurchaseRow[][] {
  const trips: PurchaseRow[][] = [];
  let current: PurchaseRow[] = [];
  let lastAt: number | null = null;
  for (const row of sorted) {
    if (lastAt != null && row.purchasedAt - lastAt > TRIP_GAP_SECONDS) {
      trips.push(current);
      current = [];
    }
    current.push(row);
    lastAt = row.purchasedAt;
  }
  if (current.length > 0) trips.push(current);
  return trips.map((trip) => {
    const lastIndex = new Map<number, number>();
    trip.forEach((r, i) => lastIndex.set(r.ingredientId, i));
    return trip.filter((r, i) => lastIndex.get(r.ingredientId) === i);
  });
}

/** The graph as a dense matrix over node indices: `before[i * n + j]` is the
 *  weight of "node i before node j". Stores see a few hundred articles at
 *  most, so n² stays small and the hot loops avoid map lookups. */
type Dense = { ids: number[]; n: number; before: Float64Array };

function toDense(graph: PairGraph, extraIds: number[] = []): Dense {
  const ids = [...graph.before.keys()];
  for (const id of extraIds) if (!graph.before.has(id)) ids.push(id);
  const n = ids.length;
  const index = new Map(ids.map((id, i) => [id, i]));
  const before = new Float64Array(n * n);
  for (const [a, row] of graph.before) {
    const i = index.get(a)!;
    for (const [b, w] of row) before[i * n + index.get(b)!] += w;
  }
  return { ids, n, before };
}

/**
 * Bradley–Terry strengths by the MM algorithm (Hunter 2004), each node also
 * playing a virtual opponent of strength 1 worth {@link PRIOR_SHARE} of its
 * own weight, half won, half lost. Higher θ = picked earlier.
 */
function fitStrengths({ n, before }: Dense): Float64Array {
  const wins = new Float64Array(n);
  const totals = new Float64Array(n);
  // Per node: indices it was compared with, and the weight between the two.
  const nbr: number[][] = Array.from({ length: n }, () => []);
  const nbrWeight: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const wij = before[i * n + j];
      wins[i] += wij;
      const total = wij + before[j * n + i];
      if (total > 0) {
        totals[i] += total;
        nbr[i].push(j);
        nbrWeight[i].push(total);
      }
    }
  }
  const prior = totals.map((t) => PRIOR_SHARE * t);

  let theta = new Float64Array(n).fill(1);
  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    const next = new Float64Array(n);
    let maxStep = 0;
    for (let i = 0; i < n; i++) {
      let den = prior[i] / (theta[i] + 1);
      const js = nbr[i];
      const ws = nbrWeight[i];
      for (let k = 0; k < js.length; k++) den += ws[k] / (theta[i] + theta[js[k]]);
      next[i] = (wins[i] + prior[i] / 2) / den;
      maxStep = Math.max(maxStep, Math.abs(Math.log(next[i] / theta[i])));
    }
    theta = next;
    if (maxStep < TOLERANCE) break;
  }
  return theta;
}

/**
 * Refines an order (node indices) so it breaks as little observed pair weight
 * as possible: each node in turn moves to the position where the weight of
 * pairs it contradicts is smallest, until a full pass changes nothing.
 *
 * Bradley–Terry alone can overrule a pair that was seen directly: a node
 * whose other pairs are heavy losses (one person's own walk) sinks below a
 * neighbour whose wins are heavy, even if the one direct observation between
 * the two says the opposite. Starting from the fitted order keeps what only
 * strengths can tell (where unconnected nodes go); this pass makes the result
 * agree with the pairs themselves.
 */
function minimiseViolations(order: number[], { n, before }: Dense): number[] {
  const result = [...order];
  for (let pass = 0; pass < MAX_REFINE_PASSES; pass++) {
    let moved = false;
    for (const node of order) {
      const from = result.indexOf(node);
      result.splice(from, 1);
      // cost after step q: weight contradicted with `node` inserted at q + 1.
      let cost = 0;
      for (const other of result) cost += before[other * n + node];
      let best = 0;
      let bestCost = cost;
      let costAtFrom = cost;
      for (let q = 0; q < result.length; q++) {
        const other = result[q];
        cost += before[node * n + other] - before[other * n + node];
        if (q + 1 === from) costAtFrom = cost;
        if (cost < bestCost - EPSILON) {
          bestCost = cost;
          best = q + 1;
        }
      }
      // Stay put unless the move is a real improvement.
      const to = costAtFrom <= bestCost + EPSILON ? from : best;
      result.splice(to, 0, node);
      if (to !== from) moved = true;
    }
    if (!moved) break;
  }
  return result;
}

/** Orders two nodes that were never observed together: negative = `a`
 *  first, positive = `b` first, 0 = no opinion. */
type Hint = (a: number, b: number) => number;

/** A hint from a rank map (lower = earlier); silent unless both are ranked. */
function rankHint(rank: Map<number, number>): Hint {
  return (a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    return ra == null || rb == null ? 0 : ra - rb;
  };
}

type Fit = {
  /** Node ids, picked first → last. */
  order: number[];
  /** Real observations only (no hints), over `ids`. */
  real: Dense;
  /** Real observations plus hints — what the order is fitted to. */
  combined: Dense;
  theta: Float64Array;
};

/**
 * Fits and orders a graph. With a `hint`, every pair of nodes never observed
 * together gets a weak observation ({@link CATEGORY_HINT_WEIGHT}) in the
 * direction the hint gives — a tie-breaker where nothing else decides.
 * `extraIds` adds nodes without observations (placed by hints alone).
 */
function fit(graph: PairGraph, hint?: Hint, extraIds: number[] = []): Fit {
  const real = toDense(graph, extraIds);
  const { ids, n } = real;
  let combined = real;
  if (hint) {
    const before = Float64Array.from(real.before);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (real.before[i * n + j] + real.before[j * n + i] > 0) continue;
        const dir = hint(ids[i], ids[j]);
        if (dir < 0) before[i * n + j] += CATEGORY_HINT_WEIGHT;
        else if (dir > 0) before[j * n + i] += CATEGORY_HINT_WEIGHT;
      }
    }
    combined = { ids, n, before };
  }
  const theta = fitStrengths(combined);
  const fitted = ids
    .map((_, i) => i)
    .sort((a, b) => theta[b] - theta[a] || ids[a] - ids[b]);
  const order = minimiseViolations(fitted, combined).map((i) => ids[i]);
  return { order, real, combined, theta };
}

/** Scores the ordered nodes with enough evidence by rank, over 0..1. */
function rankScores(
  order: number[],
  graph: PairGraph,
  minEvidence: number,
): Array<{ id: number; score: number }> {
  const ranked = order.filter((id) => (graph.count.get(id) ?? 0) >= minEvidence);
  const last = Math.max(ranked.length - 1, 1);
  return ranked.map((id, rank) => ({ id, score: rank / last }));
}

type Pick = {
  ingredientId: number;
  categoryId: number | null;
  /** Who picked it; null = unknown, or a correction (counts as one person). */
  userId: string | null;
};

/** One walk through the store: a trip, or a hand correction. */
type Walk = {
  at: number;
  picks: Pick[];
  /** For a correction: the articles the user moved (else empty). */
  moved: Set<number>;
};

type Graphs = {
  ingredients: PairGraph;
  categories: PairGraph;
  /** Each article's current category, as far as the history knows it. */
  categoryOf: Map<number, number | null>;
};

/** The pair graphs over the trips and corrections of one store. */
function buildGraphs(rows: PurchaseRow[], corrections: WalkCorrection[]): Graphs {
  const categoryOf = new Map<number, number | null>();
  const sorted = [...rows].sort(
    (a, b) => a.purchasedAt - b.purchasedAt || a.id - b.id,
  );
  const walks: Walk[] = splitTrips(sorted)
    .filter((t) => t.length >= 2)
    .map((t) => ({
      // A trip is recorded once it has ended.
      at: t[t.length - 1].purchasedAt,
      picks: t.map((r) => ({
        ingredientId: r.ingredientId,
        categoryId: r.categoryId,
        userId: r.userId ?? null,
      })),
      moved: new Set<number>(),
    }));
  for (const r of rows) categoryOf.set(r.ingredientId, r.categoryId);

  /** Per article, when a correction last moved it. */
  const movedAt = new Map<number, number>();
  for (const c of corrections) {
    const seen = new Set<number>();
    const picks: Pick[] = [];
    const moved = new Set<number>();
    for (const item of c.items) {
      if (seen.has(item.ingredientId)) continue;
      seen.add(item.ingredientId);
      categoryOf.set(item.ingredientId, item.categoryId);
      picks.push({
        ingredientId: item.ingredientId,
        categoryId: item.categoryId,
        userId: null,
      });
      if (item.moved) moved.add(item.ingredientId);
    }
    if (picks.length < 2 || moved.size === 0) continue;
    walks.push({ at: c.createdAt, picks, moved });
    for (const id of moved) {
      movedAt.set(id, Math.max(movedAt.get(id) ?? -Infinity, c.createdAt));
    }
  }
  // Oldest → newest; on equal times a correction counts as the newer.
  walks.sort((a, b) => a.at - b.at || a.moved.size - b.moved.size);
  const recent = walks.slice(-MAX_TRIPS).reverse(); // newest first → index = k

  const ingredients = new PairGraph();
  const categories = new PairGraph();
  const supersededBefore = (id: number) => movedAt.get(id) ?? -Infinity;
  recent.forEach((walk, k) => {
    const isCorrection = walk.moved.size > 0;
    const walkWeight = DECAY ** k * (isCorrection ? CORRECTION_WEIGHT : 1);
    const { picks } = walk;
    for (let i = 0; i < picks.length; i++) {
      for (let j = i + 1; j < picks.length; j++) {
        const a = picks[i];
        const b = picks[j];
        // A correction only speaks for the articles that were moved: their
        // place relative to everything else. Pairs of two untouched articles
        // keep whatever the trips say (or don't).
        if (
          isCorrection &&
          !walk.moved.has(a.ingredientId) &&
          !walk.moved.has(b.ingredientId)
        ) {
          continue;
        }
        const superseded =
          walk.at < supersededBefore(a.ingredientId) ||
          walk.at < supersededBefore(b.ingredientId);
        const samePerson = a.userId === b.userId;
        const w =
          walkWeight *
          (samePerson ? 1 : CROSS_PERSON_WEIGHT) *
          (superseded ? SUPERSEDED_FACTOR : 1);
        ingredients.add(a.ingredientId, b.ingredientId, w);
        if (
          a.categoryId != null &&
          b.categoryId != null &&
          a.categoryId !== b.categoryId
        ) {
          categories.add(a.categoryId, b.categoryId, w);
        }
      }
    }
  });
  return { ingredients, categories, categoryOf };
}

export type LearnedOrderOptions = {
  /** The store's configured category order (category ids, first → last);
   *  feeds the category hints where the learned category order says nothing. */
  configuredCategoryOrder?: number[];
};

/** Fits categories, then articles with category hints. */
function fitStore(
  rows: PurchaseRow[],
  corrections: WalkCorrection[],
  options: LearnedOrderOptions,
) {
  const graphs = buildGraphs(rows, corrections);
  // Categories: observed pairs, the configured order breaking the rest.
  const configured = options.configuredCategoryOrder ?? [];
  const categoryFit = fit(
    graphs.categories,
    rankHint(new Map(configured.map((id, i) => [id, i]))),
    configured,
  );
  // Articles: observed pairs, the category order breaking the rest (only
  // between different categories — within one, nothing to go by).
  const categoryRank = rankHint(
    new Map(categoryFit.order.map((id, i) => [id, i])),
  );
  const ingredientFit = fit(graphs.ingredients, (a, b) => {
    const ca = graphs.categoryOf.get(a);
    const cb = graphs.categoryOf.get(b);
    return ca == null || cb == null || ca === cb ? 0 : categoryRank(ca, cb);
  });
  return { graphs, categoryFit, ingredientFit };
}

/** Learned order for ONE supermarket from its purchase rows (any order) and
 *  its hand corrections. */
export function computeLearnedOrder(
  rows: PurchaseRow[],
  corrections: WalkCorrection[] = [],
  options: LearnedOrderOptions = {},
): LearnedOrder {
  const { graphs, categoryFit, ingredientFit } = fitStore(
    rows,
    corrections,
    options,
  );
  return {
    ingredients: rankScores(
      ingredientFit.order,
      graphs.ingredients,
      MIN_INGREDIENT_EVIDENCE,
    ).map(({ id, score }) => ({ ingredientId: id, score })),
    categories: rankScores(
      categoryFit.order,
      graphs.categories,
      MIN_CATEGORY_EVIDENCE,
    ).map(({ id, score }) => ({ categoryId: id, score })),
  };
}

/**
 * How the order between an article and the one before it is backed:
 *   - "observed": the two were seen together (a trip or a correction);
 *   - "category": never together, a category hint decides;
 *   - "inferred": never together, no hint — follows from other articles.
 */
export type WalkRelation = "observed" | "category" | "inferred";

export type WalkOrderDetail = {
  ingredientId: number;
  /** Fitted strength spread over 0..1 (0 = front of the store). Close values
   *  of neighbours mean the order between them is nearly a coin toss. */
  strength: number;
  /** Number of observed pairs (trips and corrections; hints don't count). */
  evidence: number;
  /** Relation to the previous article; null for the first. */
  relation: WalkRelation | null;
  /** True when the model sees the previous article and this one as about
   *  equally likely first (P < {@link TIE_PROBABILITY}). */
  tie: boolean;
};

/**
 * Every article the store's history places, first → last, with what backs
 * its place — the list the "Laufweg" editor shows. Unlike
 * {@link computeLearnedOrder} it keeps articles below the evidence threshold:
 * they have a place in the fit, and the editor is where that place gets
 * confirmed or corrected.
 */
export function computeWalkOrder(
  rows: PurchaseRow[],
  corrections: WalkCorrection[] = [],
  options: LearnedOrderOptions = {},
): WalkOrderDetail[] {
  const { graphs, ingredientFit } = fitStore(rows, corrections, options);
  const { order, real, combined, theta } = ingredientFit;
  const n = real.n;
  const index = new Map(real.ids.map((id, i) => [id, i]));
  const logs = order.map((id) => Math.log(theta[index.get(id)!]));
  const hi = Math.max(...logs);
  const lo = Math.min(...logs);
  const span = hi - lo;
  return order.map((id, pos) => {
    const i = index.get(id)!;
    let relation: WalkRelation | null = null;
    let tie = false;
    if (pos > 0) {
      const p = index.get(order[pos - 1])!;
      if (real.before[p * n + i] + real.before[i * n + p] > 0) {
        relation = "observed";
      } else if (combined.before[p * n + i] + combined.before[i * n + p] > 0) {
        relation = "category";
      } else {
        relation = "inferred";
      }
      tie = theta[p] / (theta[p] + theta[i]) < TIE_PROBABILITY;
    }
    return {
      ingredientId: id,
      strength: span > 0 ? (hi - logs[pos]) / span : 0,
      evidence: graphs.ingredients.count.get(id) ?? 0,
      relation,
      tie,
    };
  });
}

/** True when the order has anything to sort by. */
export function hasLearnedOrder(order: LearnedOrder | null | undefined): boolean {
  return (
    order != null && (order.ingredients.length > 0 || order.categories.length > 0)
  );
}
