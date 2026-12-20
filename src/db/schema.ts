import { sql } from "drizzle-orm";
import {
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  index,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

const now = sql`(unixepoch())`;

export const recipe = sqliteTable("recipe", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description"),
  sourceUrl: text("source_url"),
  photoPath: text("photo_path"),
  servings: integer("servings").notNull().default(1),
  prepTimeMin: integer("prep_time_min"),
  cookTimeMin: integer("cook_time_min"),
  /**
   * User flag: "this recipe needs a later edit" (a wrong amount, a missing
   * step, a photo to add …). Set/cleared from the recipe detail page; the
   * recipe list can filter to just the flagged ones. Purely a reminder — it
   * has no effect on parsing, planning or shopping.
   */
  needsUpdate: integer("needs_update", { mode: "boolean" })
    .notNull()
    .default(false),
  /**
   * Optional free-text reason the user gave when flagging the recipe ("Mehl-
   * menge stimmt nicht"). Shown as a hint at the top of the recipe. Several
   * flaggings (e.g. from different shopping-list rows) append, one per line.
   * Cleared together with {@link needsUpdate}.
   */
  needsUpdateNote: text("needs_update_note"),
  createdAt: integer("created_at").notNull().default(now),
  updatedAt: integer("updated_at").notNull().default(now),
});

export const recipeSection = sqliteTable(
  "recipe_section",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    title: text("title"),
    instructions: text("instructions").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("recipe_section_recipe_idx").on(t.recipeId)],
);

/**
 * Bulk-reparse mute: suppress a recipe (raw_line NULL) or a single source line
 * (raw_line = the trimmed raw line) from the bulk-reparse scan, for diffs the
 * user has intentionally hand-handled. Keyed on (recipe_id, raw_line) — NOT a
 * recipe_ingredient id, because apply recreates rows while the raw source line
 * is stable. Permanent until removed; editing the line's raw text changes the
 * key (a new line resurfaces), and deleting the recipe cascades the mute.
 */
export const reparseMute = sqliteTable(
  "reparse_mute",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    rawLine: text("raw_line"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("reparse_mute_recipe_idx").on(t.recipeId)],
);

/**
 * URL imports that failed ("Rezept importieren"). One row per URL: a repeated
 * failure bumps `attempts` and refreshes the error; a later successful import
 * of the same URL removes the row. Collects the pages the importer can't
 * handle yet, so they can be fixed and retried (UI + /api/v1).
 */
export const importFailure = sqliteTable(
  "import_failure",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    url: text("url").notNull(),
    /** ImportError code ("fetch" | "parse" | "noRecipe" | "image") or "unknown". */
    errorCode: text("error_code").notNull(),
    errorMessage: text("error_message").notNull(),
    attempts: integer("attempts").notNull().default(1),
    createdAt: integer("created_at").notNull().default(now),
    lastAttemptAt: integer("last_attempt_at").notNull().default(now),
  },
  (t) => [uniqueIndex("import_failure_url_idx").on(t.url)],
);

/**
 * Advance reminder attached to a recipe ("soak the chickpeas the evening
 * before"). Relative to the day the recipe is planned: `days_before` = 0 is the
 * meal day itself, 1 the day before, …; `hour` is the local hour (0–23) the
 * reminder is due. Each non-leftover meal_plan row of the recipe yields one
 * concrete occurrence per reminder (see lib/reminders/service.ts) — nothing is
 * materialized per meal, so moving a meal moves its reminders with it.
 */
export const recipeReminder = sqliteTable(
  "recipe_reminder",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    daysBefore: integer("days_before").notNull().default(0),
    hour: integer("hour").notNull(),
    text: text("text").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("recipe_reminder_recipe_idx").on(t.recipeId)],
);

export const unit = sqliteTable("unit", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  /**
   * Optional explicit plural of the canonical name ("Dose" → "Dosen"). When
   * set, it is matched against ingredient text alongside the singular and used
   * for display whenever the amount is not exactly 1. NULL = no plural; the
   * singular is shown for every amount.
   */
  plural: text("plural"),
  dimension: text("dimension", { enum: ["mass", "volume", "count"] }).notNull(),
  baseUnitId: integer("base_unit_id").references((): AnySQLiteColumn => unit.id, {
    onDelete: "set null",
  }),
  factor: real("factor").notNull().default(1),
  /**
   * Set on units that describe a physical container (Dose, Glas, Tube,
   * Packung, Flasche, Karton, Schachtel). The ingredient parser uses this
   * to suppress conjunction-splitting and prep-word stripping when a
   * container is present — the trailing adjective is then part of the
   * product name ("1 Dose chopped tomatoes" rather than "chopped" as a
   * prep instruction).
   */
  isContainer: integer("is_container", { mode: "boolean" })
    .notNull()
    .default(false),
  /**
   * When set, recipe read views render this unit's quantities as fractions
   * ("1/4 TL", "1 1/2 EL") instead of decimals. Display-only: storage stays decimal and
   * values that aren't close to a clean fraction fall back to the decimal
   * format. Natural for spoon/cup units; off by default for g/ml.
   */
  displayFraction: integer("display_fraction", { mode: "boolean" })
    .notNull()
    .default(false),
  /**
   * When true, this unit takes NO amount (e.g. "etwas", "a sprinkle", "ein
   * Schuss"). The parser never assigns it a quantity (any leading number is
   * dropped); dimension/factor/baseUnit are meaningless and forced to the
   * defaults (dimension stays non-null, factor = 1, baseUnitId = NULL).
   */
  unspecific: integer("unspecific", { mode: "boolean" })
    .notNull()
    .default(false),
});

export const unitAlias = sqliteTable("unit_alias", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  unitId: integer("unit_id")
    .notNull()
    .references(() => unit.id, { onDelete: "cascade" }),
  name: text("name").notNull().unique(),
  /**
   * Optional explicit plural of this alias ("tablespoon" → "tablespoons").
   * Matched against ingredient text alongside the singular; when this alias is
   * the matched label, its plural is shown for any amount other than 1.
   */
  plural: text("plural"),
});

export const quantifier = sqliteTable("quantifier", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  /** Numeric value of the quantifier; NULL = unspecified ("einige"). */
  value: real("value"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at").notNull().default(now),
});

export const quantifierAlias = sqliteTable("quantifier_alias", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  quantifierId: integer("quantifier_id")
    .notNull()
    .references(() => quantifier.id, { onDelete: "cascade" }),
  name: text("name").notNull().unique(),
});

export const category = sqliteTable("category", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  /**
   * When true, the recipe view lists a recipe's ingredients whose article
   * has this as its default category in their own block under a heading
   * (e.g. "Gewürze"), below the ungrouped ones. Grouped blocks follow the
   * category list's (alphabetical) order; within a block the recipe's own
   * ingredient order is kept. Display-only — no effect on shopping.
   */
  groupInRecipe: integer("group_in_recipe", { mode: "boolean" })
    .notNull()
    .default(false),
});

export const categoryAlias = sqliteTable("category_alias", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  categoryId: integer("category_id")
    .notNull()
    .references(() => category.id, { onDelete: "cascade" }),
  name: text("name").notNull().unique(),
});

export const ingredient = sqliteTable("ingredient", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  defaultCategoryId: integer("default_category_id").references(() => category.id, {
    onDelete: "set null",
  }),
  /**
   * Canonical-name parser default unit. When a recipe line matches this
   * ingredient by its *canonical* name (not via an alias) and carries no
   * explicit unit, the parser substitutes this instead of the generic
   * "Stück" fallback. Resolution order: alias default → ingredient default →
   * "Stück".
   */
  defaultUnitId: integer("default_unit_id").references(() => unit.id, {
    onDelete: "set null",
  }),
  /**
   * Optional display spelling for {@link defaultUnitId} — a unit alias the user
   * picked instead of the canonical (e.g. "clove" for unit "Zehe"). When the
   * canonical-name default unit is applied, the recipe row's display_unit gets
   * this spelling. NULL = show the canonical unit name.
   */
  defaultUnitDisplay: text("default_unit_display"),
  excludeFromShoppingList: integer("exclude_from_shopping_list", { mode: "boolean" })
    .notNull()
    .default(false),
  /**
   * Set on items the user usually owns and has stock of (Backpapier,
   * Einmachgläser, Backform, Frischhaltefolie, …). The parser auto-marks
   * the resulting recipe row as `is_optional=true` so the user decides
   * per-recipe whether to actually shop the row. Equipment items still
   * appear on the shopping list when not marked optional — the flag only
   * shifts the *default* at recipe-create time. See the unified-items
   * design notes in docs/familywall-ingredient-merge.md.
   */
  isEquipment: integer("is_equipment", { mode: "boolean" })
    .notNull()
    .default(false),
  /**
   * Diet classification used to derive recipe-level vegan/vegetarian flags.
   * NULL = unknown (user hasn't tagged this ingredient yet) and disqualifies
   * the recipe from being claimed as vegan or vegetarian. "vegan" implies
   * "vegetarian"; "meat" covers anything that is neither (fish, gelatin,
   * meat, etc.).
   */
  dietaryClass: text("dietary_class", {
    enum: ["vegan", "vegetarian", "meat"],
  }),
  createdAt: integer("created_at").notNull().default(now),
  updatedAt: integer("updated_at").notNull().default(now),
});

export const ingredientAlias = sqliteTable("ingredient_alias", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ingredientId: integer("ingredient_id")
    .notNull()
    .references(() => ingredient.id, { onDelete: "cascade" }),
  /**
   * NOT globally unique: two ingredients may share an alias (e.g. "tomatoes"
   * on both fresh Tomate and canned Dosentomate), disambiguated at match time
   * by the line's unit (see the unit decider in `findIngredientCandidates`).
   * Collisions are advisory — surfaced as a warning in the management UI, not
   * blocked. Canonical `ingredient.name` stays unique.
   */
  name: text("name").notNull(),
  /**
   * Per-alias default unit (global). Used when the parser hits this alias
   * with no explicit unit — e.g. "Knoblauchzehe" → "Zehe", "Olivenöl extra
   * virgin" → "ml".
   */
  defaultUnitId: integer("default_unit_id").references(() => unit.id, {
    onDelete: "set null",
  }),
  /**
   * Optional display spelling for {@link defaultUnitId} — a unit alias picked
   * instead of the canonical (e.g. "clove" for "Zehe"). Applied as the recipe
   * row's display_unit when this alias's default unit drives the row. NULL =
   * canonical unit name.
   */
  defaultUnitDisplay: text("default_unit_display"),
  /**
   * Optional rename applied when a recipe line matches THIS alias: the row's
   * display name becomes this instead of the alias text. Lets a unit-compound
   * alias drop its embedded unit — "Knoblauchzehe" (default unit Zehe) →
   * displayName "Knoblauch", so the line reads "3 Zehen Knoblauch" not
   * "3 Zehen Knoblauchzehe". NULL = show the matched alias verbatim (default).
   */
  displayName: text("display_name"),
});

/**
 * Learned substitutions: the user replaced `from_ingredient_id` with
 * `to_ingredient_id` ("Ersetzen" on a shopping-list row) `uses` times. One row
 * per directed pair, bumped on every replacement — whether it was a one-off
 * list swap or written into recipes. Feeds the "similar ingredients"
 * suggestions (lib/ingredients/similar.ts) so pairs the household actually
 * swaps float to the top. Deleting either ingredient drops the row.
 */
export const ingredientSubstitution = sqliteTable(
  "ingredient_substitution",
  {
    fromIngredientId: integer("from_ingredient_id")
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
    toIngredientId: integer("to_ingredient_id")
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
    uses: integer("uses").notNull().default(1),
    lastUsedAt: integer("last_used_at").notNull().default(now),
  },
  (t) => [
    primaryKey({ columns: [t.fromIngredientId, t.toIngredientId] }),
    index("ingredient_substitution_to_idx").on(t.toIngredientId),
  ],
);

/**
 * Per-ingredient unit conversion edge: `1 from_unit = factor × to_unit`.
 * Together with each unit's global dimension factor these form a graph the
 * shopping aggregator walks (see src/lib/units/convert.ts): contributions
 * normalize to a component's base unit and sum, then — when `is_container` is
 * set — the summed total is converted to the container unit (`from_unit`) and
 * rounded up ("buy whole packs"). Examples: `1 ml = 0,5 g` (density,
 * is_container=0); `1 Packung = 4 Stangen`, `1 Glas = 100 g`
 * (container, is_container=1).
 */
export const ingredientUnitConversion = sqliteTable(
  "ingredient_unit_conversion",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
    fromUnitId: integer("from_unit_id")
      .notNull()
      .references(() => unit.id, { onDelete: "cascade" }),
    toUnitId: integer("to_unit_id")
      .notNull()
      .references(() => unit.id, { onDelete: "cascade" }),
    factor: real("factor").notNull(),
    isContainer: integer("is_container", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    uniqueIndex("ingredient_unit_conversion_unique").on(
      t.ingredientId,
      t.fromUnitId,
      t.toUnitId,
    ),
  ],
);

export const recipeIngredient = sqliteTable(
  "recipe_ingredient",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sectionId: integer("section_id")
      .notNull()
      .references(() => recipeSection.id, { onDelete: "cascade" }),
    /**
     * Canonical article this line points at. NULL marks an "unassigned" line
     * (the "Nicht zugeordnet" pill): free text that isn't a reusable article
     * and never reaches a shopping list (leftovers, garnish, things kept at
     * home). For these rows `display_name` carries the text and `sub_unit_id`
     * stays NULL. RESTRICT only bites when non-null.
     */
    ingredientId: integer("ingredient_id").references(() => ingredient.id, {
      onDelete: "restrict",
    }),
    /**
     * The name the user picked or typed for this row — e.g. "Tomaten" even
     * though `ingredient_id` points at the canonical "Tomate". The recipe
     * view uses this for display; the shopping-list merge logic uses
     * `ingredient_id` so aliased rows still merge with their canonical
     * counterparts. For unassigned lines (`ingredient_id` NULL) this is the
     * line's only text and is always set.
     */
    displayName: text("display_name"),
    quantity: real("quantity"),
    /**
     * Low bound of an amount range ("2–3 EL" → quantity=3, quantityLow=2).
     * NULL = single amount. The high bound stays in `quantity`; shopping and
     * servings scaling use only `quantity`, so the high bound is always the
     * required one and the low bound is optional.
     */
    quantityLow: real("quantity_low"),
    unitId: integer("unit_id").references(() => unit.id, { onDelete: "set null" }),
    quantifierId: integer("quantifier_id").references(() => quantifier.id, {
      onDelete: "restrict",
    }),
    /**
     * Mirror of `display_unit` for the quantifier: when the source said "a"
     * but the row resolves to canonical quantifier "ein", `display_quantifier`
     * preserves "a" for display in the amount field / tooltip. Effective-amount
     * math still keys off `quantifier_id` → quantifier.value. NULL = render the
     * canonical quantifier name. Only meaningful when `quantifier_id` is set.
     */
    displayQuantifier: text("display_quantifier"),
    /**
     * Mirror of `display_name` for units: when the source said "Tasse" but
     * the row resolves to canonical unit "Cup", `display_unit` preserves
     * "Tasse" for display. Shopping-list math still keys off `unit_id`.
     */
    displayUnit: text("display_unit"),
    notes: text("notes"),
    /**
     * When true, this ingredient is "(optional) garnish"-style — the recipe
     * still works without it. The read view dims optional rows and the
     * shopping-list builder skips them when seeding from a meal plan.
     */
    isOptional: integer("is_optional", { mode: "boolean" }).notNull().default(false),
    /**
     * When true, the ingredient's quantity does NOT scale with the planned
     * servings (e.g. "1 Prise Salz", "etwas Öl"). Shopping-list contributions
     * use the recipe's amount verbatim regardless of the meal's
     * `servings_override`. Auto-set on import for rows with no parsed quantity.
     */
    fixedAmount: integer("fixed_amount", { mode: "boolean" }).notNull().default(false),
    /**
     * Original source substring this row was parsed from — kept verbatim so
     * the edit UI can show the user what the parser was working from, the
     * same way the import-review screen surfaces it. Populated by importers
     * (URL + Familywall + clipboard paste); null for manually-added rows.
     */
    rawLine: text("raw_line"),
    sortOrder: integer("sort_order").notNull().default(0),
    /**
     * Part of the recipe's "needs update" reminder: this line is the one the
     * user flagged the recipe through (the shopping-list row it came from).
     * The recipe view highlights it. Rows are rewritten on every save, so the
     * editor and bulk reparse carry the flag through; clearing the recipe's
     * flag clears all of these.
     */
    needsUpdate: integer("needs_update", { mode: "boolean" })
      .notNull()
      .default(false),
    /**
     * Self-referencing FK: when non-null, this row is an ALTERNATIVE for
     * the recipe_ingredient row with the given id. Alternatives are always
     * `isOptional = true`, sort immediately after their primary, and are
     * grouped under it in both the editor and the read-only view. Depth is
     * always exactly 1 — an alternative cannot itself have alternatives
     * (enforced in the service layer, not the DB).
     */
    alternativeForId: integer("alternative_for_id").references(
      (): AnySQLiteColumn => recipeIngredient.id,
      { onDelete: "cascade" },
    ),
  },
  (t) => [
    index("recipe_ingredient_section_idx").on(t.sectionId),
    index("recipe_ingredient_alternative_for_idx").on(t.alternativeForId),
  ],
);

export const tag = sqliteTable("tag", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
});

export const recipeTag = sqliteTable(
  "recipe_tag",
  {
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.tagId] })],
);

// ─── Auth (better-auth) ─────────────────────────────────────────────────────
// The four tables better-auth's core owns, in the shape its CLI generates
// (`npx auth generate`). Timestamps are epoch milliseconds, unlike the rest of
// the schema (epoch seconds) — that is better-auth's convention, kept as-is.

const nowMs = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

/** A household member. Created by better-auth on their first Authentik login. */
export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .default(false)
    .notNull(),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(nowMs)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(nowMs)
    .$onUpdate(() => new Date())
    .notNull(),
});

/** A browser login. Its token travels in the signed session cookie. */
export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(nowMs)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

/**
 * A user's identity at a login provider — for nomly always Authentik
 * (`provider_id = "authentik"`, `account_id` = the OIDC `sub`). better-auth
 * resolves a login by this pair before anything else.
 */
export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp_ms",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(nowMs)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    index("account_user_id_idx").on(t.userId),
    uniqueIndex("account_provider_account_uq").on(t.providerId, t.accountId),
  ],
);

/** Short-lived values better-auth keeps between requests (OAuth state etc.). */
export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(nowMs)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(nowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

// ─── OAuth authorization server for MCP (better-auth jwt + mcp + cimd) ───────
// Generated by `npx auth generate` for the jwt(), mcp() and cimd() plugins
// and kept verbatim. `jwks` holds the keys access tokens are signed with; the
// oauth_* tables hold MCP clients, their grants, consents and tokens.

export const jwks = sqliteTable("jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  alg: text("alg"),
  crv: text("crv"),
});

export const oauthClient = sqliteTable(
  "oauth_client",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: integer("disabled", { mode: "boolean" }).default(false),
    skipConsent: integer("skip_consent", { mode: "boolean" }),
    enableEndSession: integer("enable_end_session", { mode: "boolean" }),
    subjectType: text("subject_type"),
    scopes: text("scopes", { mode: "json" }),
    clientCredentialsScopes: text("client_credentials_scopes", {
      mode: "json",
    }).default([]),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts", { mode: "json" }),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris", { mode: "json" }).notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris", { mode: "json" }),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: integer(
      "backchannel_logout_session_required",
      { mode: "boolean" },
    ),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types", { mode: "json" }),
    responseTypes: text("response_types", { mode: "json" }),
    requirePKCE: integer("require_pkce", { mode: "boolean" }),
    dpopBoundAccessTokens: integer("dpop_bound_access_tokens", {
      mode: "boolean",
    }).default(false),
    referenceId: text("reference_id"),
    metadata: text("metadata", { mode: "json" }),
  },
  (table) => [index("oauthClient_userId_idx").on(table.userId)],
);

export const oauthResource = sqliteTable("oauth_resource", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes", { mode: "json" }),
  customClaims: text("custom_claims", { mode: "json" }),
  dpopBoundAccessTokensRequired: integer("dpop_bound_access_tokens_required", {
    mode: "boolean",
  }).default(false),
  disabled: integer("disabled", { mode: "boolean" }).default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
  policyVersion: integer("policy_version").default(1),
  metadata: text("metadata", { mode: "json" }),
});

export const oauthClientResource = sqliteTable(
  "oauth_client_resource",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: text("metadata", { mode: "json" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("oauthClientResource_clientId_resourceId_uidx").on(
      table.clientId,
      table.resourceId,
    ),
    index("oauthClientResource_clientId_idx").on(table.clientId),
    index("oauthClientResource_resourceId_idx").on(table.resourceId),
  ],
);

export const oauthRefreshToken = sqliteTable(
  "oauth_refresh_token",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources", { mode: "json" }),
    requestedUserInfoClaims: text("requested_user_info_claims", {
      mode: "json",
    }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    revoked: integer("revoked", { mode: "timestamp_ms" }),
    rotatedAt: integer("rotated_at", { mode: "timestamp_ms" }),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: integer("rotation_replay_expires_at", {
      mode: "timestamp_ms",
    }),
    authTime: integer("auth_time", { mode: "timestamp_ms" }),
    confirmation: text("confirmation", { mode: "json" }),
    scopes: text("scopes", { mode: "json" }).notNull(),
  },
  (table) => [
    index("oauthRefreshToken_clientId_idx").on(table.clientId),
    index("oauthRefreshToken_sessionId_idx").on(table.sessionId),
    index("oauthRefreshToken_userId_idx").on(table.userId),
    index("oauthRefreshToken_authorizationCodeId_idx").on(
      table.authorizationCodeId,
    ),
  ],
);

export const oauthAccessToken = sqliteTable(
  "oauth_access_token",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources", { mode: "json" }),
    requestedUserInfoClaims: text("requested_user_info_claims", {
      mode: "json",
    }),
    refreshId: text("refresh_id").references(() => oauthRefreshToken.id, {
      onDelete: "cascade",
    }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    revoked: integer("revoked", { mode: "timestamp_ms" }),
    confirmation: text("confirmation", { mode: "json" }),
    scopes: text("scopes", { mode: "json" }).notNull(),
  },
  (table) => [
    index("oauthAccessToken_clientId_idx").on(table.clientId),
    index("oauthAccessToken_sessionId_idx").on(table.sessionId),
    index("oauthAccessToken_userId_idx").on(table.userId),
    index("oauthAccessToken_authorizationCodeId_idx").on(
      table.authorizationCodeId,
    ),
    index("oauthAccessToken_refreshId_idx").on(table.refreshId),
  ],
);

export const oauthConsent = sqliteTable(
  "oauth_consent",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources", { mode: "json" }),
    requestedUserInfoClaims: text("requested_user_info_claims", {
      mode: "json",
    }),
    scopes: text("scopes", { mode: "json" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("oauthConsent_clientId_idx").on(table.clientId),
    index("oauthConsent_userId_idx").on(table.userId),
  ],
);

export const oauthClientAssertion = sqliteTable("oauth_client_assertion", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

/** Per-user favorite recipes. Removing a user (or a recipe) cascades here. */
export const recipeFavorite = sqliteTable(
  "recipe_favorite",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.recipeId] })],
);

export const mealPlan = sqliteTable(
  "meal_plan",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "restrict" }),
    date: text("date").notNull(), // ISO date YYYY-MM-DD
    servingsOverride: integer("servings_override"),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
    /**
     * "We're eating the same dish again" — a leftover day. A leftover meal is
     * skipped by the shopping-list builder and by the "when is this ingredient
     * next needed" timing (you cooked/bought for it on the original day), and
     * doesn't count toward recipe usage stats. It still shows on the plan,
     * muted and labelled.
     */
    isLeftover: integer("is_leftover", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("meal_plan_date_idx").on(t.date)],
);

export const supermarket = sqliteTable("supermarket", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  /** Optional logo (`photos/<uuid>.webp`), shown in the shopping list's
   *  store picker. Without one the store renders as a name pill. */
  logoPath: text("logo_path"),
  /** Short line under the logo/name in the store picker (e.g. "Bahnhof"). */
  subtitle: text("subtitle"),
  /** Pill fill in the store picker, `#rrggbb`; null → theme default. */
  bgColor: text("bg_color"),
  /** Name/subtitle color on that pill, `#rrggbb`; null → picked for
   *  contrast against the fill. */
  textColor: text("text_color"),
  /** How large the logo appears in its pill, in percent (100 = edge to
   *  edge). The pill itself always takes the logo's aspect ratio; null → the
   *  default. */
  logoScale: integer("logo_scale"),
});

export const supermarketCategory = sqliteTable(
  "supermarket_category",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    supermarketId: integer("supermarket_id")
      .notNull()
      .references(() => supermarket.id, { onDelete: "cascade" }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => category.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    uniqueIndex("supermarket_category_unique").on(t.supermarketId, t.categoryId),
  ],
);

export const shoppingItem = sqliteTable(
  "shopping_item",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
    quantity: real("quantity"),
    unitId: integer("unit_id").references(() => unit.id, { onDelete: "set null" }),
    categoryId: integer("category_id").references(() => category.id, {
      onDelete: "set null",
    }),
    checked: integer("checked", { mode: "boolean" }).notNull().default(false),
    checkedAt: integer("checked_at"),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => [
    index("shopping_item_checked_idx").on(t.checked, t.checkedAt),
  ],
);

/**
 * Additive manual amounts on a shopping item. Each row is its own
 * contribution — the aggregator sums these together with the per-meal
 * `shopping_item_source` contributions for the matching dimension.
 *
 * Multiple rows per (item, dimension) are allowed: the "Weitere Menge"
 * button always inserts a fresh row, and edits to displayed amounts
 * proportionally scale whatever's already in that dimension.
 */
export const shoppingItemAmount = sqliteTable(
  "shopping_item_amount",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references((): AnySQLiteColumn => shoppingItem.id, { onDelete: "cascade" }),
    unitId: integer("unit_id").references(() => unit.id, { onDelete: "set null" }),
    quantity: real("quantity"),
    /**
     * Persisted (not derived) so the aggregator can group without a unit
     * join. Must match `unit.dimension` when `unit_id` is set, else "none".
     */
    dimension: text("dimension", {
      enum: ["mass", "volume", "count", "none"],
    }).notNull(),
  },
  (t) => [index("shopping_item_amount_item_idx").on(t.itemId)],
);

/**
 * The "Auf Lager" (in‑stock) line of a shopping item — at most one row per
 * item (unique on `item_id`). The aggregator treats it as a *subtraction*:
 * the quantity is converted to the matching connected component's base unit
 * and removed from the summed total before containerization, clamped at zero.
 * Stock whose unit shares no component with a positive contribution is stored
 * and displayed as a position but has no effect on the total.
 */
export const shoppingItemStock = sqliteTable(
  "shopping_item_stock",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => shoppingItem.id, { onDelete: "cascade" }),
    quantity: real("quantity"),
    unitId: integer("unit_id").references(() => unit.id, { onDelete: "set null" }),
    /**
     * Persisted (not derived) so the aggregator can group without a unit join.
     * Must match `unit.dimension` when `unit_id` is set, else "none".
     */
    dimension: text("dimension", {
      enum: ["mass", "volume", "count", "none"],
    }).notNull(),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => [uniqueIndex("shopping_item_stock_item_unique").on(t.itemId)],
);

/**
 * One recipe-meal contribution to a shopping item. Self-sufficient: once
 * added, it carries snapshots of everything the list needs to render, so
 * editing/deleting the originating recipe or meal never mutates the list.
 * The links to meal_plan / recipe / recipe_ingredient are SOFT (nullable,
 * ON DELETE SET NULL) — kept only for grouping + provenance while those rows
 * exist, and detached (not destroyed) when they go away.
 */
export const shoppingItemSource = sqliteTable(
  "shopping_item_source",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => shoppingItem.id, { onDelete: "cascade" }),
    /**
     * Soft link to the originating planned meal. Set while the meal is
     * planned (so grouping and the "already on the list" check work);
     * SET NULL when the meal is deleted — the contribution survives.
     */
    mealPlanId: integer("meal_plan_id").references(() => mealPlan.id, {
      onDelete: "set null",
    }),
    /**
     * Soft provenance link to the exact recipe line. SET NULL on recipe edit
     * (which recreates recipe_ingredient rows). Nothing reads this
     * functionally — all needed values are snapshotted below.
     */
    recipeIngredientId: integer("recipe_ingredient_id").references(
      () => recipeIngredient.id,
      { onDelete: "set null" },
    ),
    /** Soft link to the recipe, for the "open recipe" action + grouping. */
    recipeId: integer("recipe_id").references(() => recipe.id, {
      onDelete: "set null",
    }),
    /** Snapshot of the recipe title at add time (display + grouping). */
    recipeTitle: text("recipe_title"),
    /** Snapshot of the meal's date (ISO YYYY-MM-DD) at add time. */
    mealDate: text("meal_date"),
    /** Snapshot of the meal's note at add time. */
    mealNote: text("meal_note"),
    /** Snapshot of the recipe line's note at add time. */
    recipeNotes: text("recipe_notes"),
    /**
     * Snapshot of the line's fixed-amount flag. Drives the servings re-scale
     * (fixed rows don't scale) without reading the — possibly changed —
     * recipe.
     */
    fixedAmount: integer("fixed_amount", { mode: "boolean" })
      .notNull()
      .default(false),
    contributedQuantity: real("contributed_quantity"),
    contributedUnitId: integer("contributed_unit_id").references(() => unit.id, {
      onDelete: "set null",
    }),
    addedAt: integer("added_at").notNull().default(now),
  },
  (t) => [
    index("shopping_item_source_item_idx").on(t.itemId),
    index("shopping_item_source_meal_idx").on(t.mealPlanId),
  ],
);

/**
 * One purchase event per ingredient: written when a shopping item is checked
 * off ("bought"). Retained forever — the source `shopping_item` is swept 24 h
 * after being checked (and dropped outright on "Liste leeren"), so this table
 * is the *only* durable record of buying cadence. It feeds the per-ingredient
 * "zuletzt gekauft" / "im Schnitt alle N Tage" statistics and the "fällige
 * Zutaten" suggestions when building a new list.
 *
 * `shopping_item_id` is a SOFT correlation (a plain integer, NOT a foreign
 * key): it lets an un-check retract exactly the purchase a check created,
 * while the row survives the item's later deletion. Reactivating a checked
 * item (re-adding it within the grace window) nulls the link instead, so the
 * purchase stays as history. Ids never repeat
 * (AUTOINCREMENT), so a stale value can't collide with a future item.
 */
export const ingredientPurchase = sqliteTable(
  "ingredient_purchase",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
    /** Soft link to the checked-off `shopping_item` (see table note). */
    shoppingItemId: integer("shopping_item_id"),
    /** When the item was checked off (unix seconds) — the purchase moment. */
    purchasedAt: integer("purchased_at").notNull(),
    /**
     * The supermarket filter that was active when the item was checked off,
     * or null when none was. The sequence of check-offs per store is what the
     * shopping list's learned walking order is computed from (see
     * `lib/shopping/learned-order.ts`). SET NULL on store deletion so the
     * row keeps feeding the buying-cadence statistics.
     */
    supermarketId: integer("supermarket_id").references(() => supermarket.id, {
      onDelete: "set null",
    }),
    /**
     * Who checked the item off, or null (rows from before this was recorded,
     * API-token calls without a session user, removed users). Within one
     * shopping trip, check-offs by the same person are a reliable walking
     * sequence; between two people who split up they are not, so the learned
     * order weights those pairs down (see `lib/shopping/learned-order.ts`).
     */
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [
    index("ingredient_purchase_ingredient_idx").on(
      t.ingredientId,
      t.purchasedAt,
    ),
    index("ingredient_purchase_item_idx").on(t.shoppingItemId),
    index("ingredient_purchase_store_idx").on(t.supermarketId, t.purchasedAt),
  ],
);

/**
 * Why a purchase was on the list: a snapshot of the checked-off item's
 * contributions at check time, one row per contribution — a planned meal
 * (`meal`), a staple group (`staple`) or a manual amount (`manual`; also an
 * item with no contribution at all, e.g. added without an amount). Written
 * with the purchase and dropped with it (cascade), so it stays readable after
 * the item, meal or group is gone. Purchases recorded before this table
 * existed mostly have no rows (unknown source).
 *
 * Recipe / meal / group links are soft (SET NULL); the titles and the meal
 * date are snapshots. Nothing reads this for the buying cadence yet — it is
 * provenance, shown per purchase.
 */
export const ingredientPurchaseSource = sqliteTable(
  "ingredient_purchase_source",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    purchaseId: integer("purchase_id")
      .notNull()
      .references(() => ingredientPurchase.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["meal", "staple", "manual"] }).notNull(),
    mealPlanId: integer("meal_plan_id").references(() => mealPlan.id, {
      onDelete: "set null",
    }),
    recipeId: integer("recipe_id").references(() => recipe.id, {
      onDelete: "set null",
    }),
    /** Snapshot of the recipe title (meal sources). */
    recipeTitle: text("recipe_title"),
    /** Snapshot of the meal's date, ISO YYYY-MM-DD (meal sources). */
    mealDate: text("meal_date"),
    stapleGroupId: integer("staple_group_id").references(() => stapleGroup.id, {
      onDelete: "set null",
    }),
    /** Snapshot of the staple group's name (staple sources). */
    stapleGroupName: text("staple_group_name"),
  },
  (t) => [index("ingredient_purchase_source_purchase_idx").on(t.purchaseId)],
);

/**
 * A hand-corrected walking order for one supermarket ("Laufweg" tab in the
 * store's Stammdaten). The learned order treats it as a heavily weighted walk
 * at `created_at` that places the articles the user moved against the rest
 * of the list, and discounts older observations of those articles — so the
 * correction is their new starting point and later trips keep refining it
 * (see `lib/shopping/learned-order.ts`).
 * Kept as history; only the newest few within the learning window count.
 */
export const supermarketWalkCorrection = sqliteTable(
  "supermarket_walk_correction",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    supermarketId: integer("supermarket_id")
      .notNull()
      .references(() => supermarket.id, { onDelete: "cascade" }),
    /** Who saved it; null for API-token calls or removed users. */
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [
    index("supermarket_walk_correction_store_idx").on(
      t.supermarketId,
      t.createdAt,
    ),
  ],
);

/** The list of a {@link supermarketWalkCorrection} as saved, in walking
 *  order. A deleted (or merged-away) article drops out of the correction. */
export const supermarketWalkCorrectionItem = sqliteTable(
  "supermarket_walk_correction_item",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    correctionId: integer("correction_id")
      .notNull()
      .references(() => supermarketWalkCorrection.id, { onDelete: "cascade" }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** True for the articles the user moved; only those are placed by the
     *  correction. The rest of the list is kept as the context they were
     *  placed in. */
    moved: integer("moved", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    index("supermarket_walk_correction_item_correction_idx").on(
      t.correctionId,
      t.position,
    ),
    index("supermarket_walk_correction_item_ingredient_idx").on(t.ingredientId),
  ],
);

export const stapleGroup = sqliteTable("staple_group", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
  /**
   * "Nach Kaufrhythmus filtern": when adding this list to the shopping list,
   * only articles that are due by their buying cadence (or have too little
   * history to tell) are offered; the rest sit behind "alle anzeigen".
   */
  filterByCadence: integer("filter_by_cadence", { mode: "boolean" })
    .notNull()
    .default(false),
  createdAt: integer("created_at").notNull().default(now),
  updatedAt: integer("updated_at").notNull().default(now),
});

export const stapleGroupItem = sqliteTable(
  "staple_group_item",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupId: integer("group_id")
      .notNull()
      .references(() => stapleGroup.id, { onDelete: "cascade" }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
    /**
     * Optional default quantity. NULL = no quantity preset; the add still
     * writes a `shopping_item_staple_source` row (with NULL quantity) so the
     * contribution is traceable, but it does not contribute to displayed
     * amounts.
     */
    quantity: real("quantity"),
    unitId: integer("unit_id").references(() => unit.id, {
      onDelete: "set null",
    }),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    uniqueIndex("staple_group_item_unique").on(t.groupId, t.ingredientId),
    index("staple_group_item_group_idx").on(t.groupId),
  ],
);

/**
 * Mirrors `shopping_item_source` for staple-group adds. One row per
 * "this shopping item received a contribution from this staple group".
 * The read-side aggregator sums these alongside meal sources and manual
 * amounts; the "Liste leeren" dialog groups by `staple_group_id` to offer
 * per-group removal.
 */
export const shoppingItemStapleSource = sqliteTable(
  "shopping_item_staple_source",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => shoppingItem.id, { onDelete: "cascade" }),
    /**
     * Soft link to the originating staple group. Set while the group exists
     * (for grouping + the clear dialog); SET NULL when the group is deleted —
     * the contribution survives (its display name is snapshotted below).
     */
    stapleGroupId: integer("staple_group_id").references(() => stapleGroup.id, {
      onDelete: "set null",
    }),
    /**
     * Nullable so removing a single staple-group entry doesn't retroactively
     * strip past contributions from the running list. The clear dialog
     * groups by `staple_group_id` regardless.
     */
    stapleGroupItemId: integer("staple_group_item_id").references(
      () => stapleGroupItem.id,
      { onDelete: "set null" },
    ),
    /** Snapshot of the staple group's name at add time (display). */
    stapleGroupName: text("staple_group_name"),
    contributedQuantity: real("contributed_quantity"),
    contributedUnitId: integer("contributed_unit_id").references(() => unit.id, {
      onDelete: "set null",
    }),
    addedAt: integer("added_at").notNull().default(now),
  },
  (t) => [
    index("shopping_item_staple_source_item_idx").on(t.itemId),
    index("shopping_item_staple_source_group_idx").on(t.stapleGroupId),
  ],
);

/**
 * Marker rows: `(ingredient_id, supermarket_id)` means "this ingredient is
 * not carried at this supermarket". The shopping list renders matching items
 * in a muted bottom group when that supermarket is the active filter (spec
 * §6). Composite primary key — at most one row per pair.
 */
export const ingredientSupermarketUnavailable = sqliteTable(
  "ingredient_supermarket_unavailable",
  {
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredient.id, { onDelete: "cascade" }),
    supermarketId: integer("supermarket_id")
      .notNull()
      .references(() => supermarket.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.ingredientId, t.supermarketId] })],
);

/**
 * "Gab es hier heute nicht": the shopping item `shopping_item_id` was not in
 * stock at `supermarket_id` on the calendar day `skipped_on` (ISO date, the
 * device's local day). Unlike `ingredient_supermarket_unavailable` this is
 * bound to the list entry and expires with the day — the item stays on the
 * general list and only drops out of that store's view until tomorrow. No
 * purchase is recorded, so a skip never feeds the store's learned order.
 * Expired rows are purged by the shopping sweep.
 */
export const shoppingItemSkip = sqliteTable(
  "shopping_item_skip",
  {
    shoppingItemId: integer("shopping_item_id")
      .notNull()
      .references(() => shoppingItem.id, { onDelete: "cascade" }),
    supermarketId: integer("supermarket_id")
      .notNull()
      .references(() => supermarket.id, { onDelete: "cascade" }),
    skippedOn: text("skipped_on").notNull(),
  },
  (t) => [primaryKey({ columns: [t.shoppingItemId, t.supermarketId] })],
);

export const icalFeed = sqliteTable("ical_feed", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  color: text("color").notNull().default("#3b82f6"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  rawIcs: text("raw_ics"),
  rawIcsFetchedAt: integer("raw_ics_fetched_at"),
  lastFetchedAt: integer("last_fetched_at"),
  lastErrorAt: integer("last_error_at"),
  lastErrorMessage: text("last_error_message"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at").notNull().default(now),
});

export const apiToken = sqliteTable("api_token", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  // Access scope. "full" tokens reach the whole API (the historical default,
  // so existing rows keep working). "embed" tokens are restricted to the
  // read-only embed allow-list (see proxy.ts) — used by the Home Assistant
  // recipe iframe, where the token must travel in the URL.
  scope: text("scope", { enum: ["full", "embed"] })
    .notNull()
    .default("full"),
  lastUsedAt: integer("last_used_at"),
  createdAt: integer("created_at").notNull().default(now),
  revokedAt: integer("revoked_at"),
});

export const appSetting = sqliteTable("app_setting", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type Recipe = typeof recipe.$inferSelect;
export type NewRecipe = typeof recipe.$inferInsert;
export type Ingredient = typeof ingredient.$inferSelect;
export type Unit = typeof unit.$inferSelect;
export type Category = typeof category.$inferSelect;
export type Supermarket = typeof supermarket.$inferSelect;
export type ShoppingItem = typeof shoppingItem.$inferSelect;
export type MealPlan = typeof mealPlan.$inferSelect;
export type ApiToken = typeof apiToken.$inferSelect;
export type StapleGroup = typeof stapleGroup.$inferSelect;
export type StapleGroupItem = typeof stapleGroupItem.$inferSelect;
export type ShoppingItemStapleSource = typeof shoppingItemStapleSource.$inferSelect;
export type IcalFeed = typeof icalFeed.$inferSelect;
export type NewIcalFeed = typeof icalFeed.$inferInsert;
export type IngredientPurchase = typeof ingredientPurchase.$inferSelect;
export type NewIngredientPurchase = typeof ingredientPurchase.$inferInsert;
