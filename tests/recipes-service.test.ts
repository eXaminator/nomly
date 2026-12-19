import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const tempDir = mkdtempSync(join(tmpdir(), "nomly-recipes-service-"));
process.env.DATABASE_URL = join(tempDir, "test.db");

{
  const sqlite = new Database(process.env.DATABASE_URL);
  const tmpDb = drizzle(sqlite);
  migrate(tmpDb, { migrationsFolder: "./drizzle" });
  sqlite.close();
}

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

type Ids = {
  tomatensuppe: number;
  spaghettiBolognese: number;
  apfelkuchen: number;
  unknownRecipe: number;
};

async function seed(): Promise<Ids> {
  const { db } = await import("@/db");
  const {
    ingredient,
    ingredientAlias,
    recipe,
    recipeIngredient,
    recipeSection,
    recipeTag,
    tag,
  } = await import("@/db/schema");

  db.delete(recipeTag).run();
  db.delete(recipeIngredient).run();
  db.delete(recipeSection).run();
  db.delete(recipe).run();
  db.delete(tag).run();
  db.delete(ingredientAlias).run();
  db.delete(ingredient).run();

  const tomate = db
    .insert(ingredient)
    .values({ name: "Tomate", dietaryClass: "vegan" })
    .returning({ id: ingredient.id })
    .all()[0].id;
  db.insert(ingredientAlias)
    .values({ ingredientId: tomate, name: "Strauchtomate" })
    .run();
  const basilikum = db
    .insert(ingredient)
    .values({ name: "Basilikum", dietaryClass: "vegan" })
    .returning({ id: ingredient.id })
    .all()[0].id;
  const hack = db
    .insert(ingredient)
    .values({ name: "Hackfleisch", dietaryClass: "meat" })
    .returning({ id: ingredient.id })
    .all()[0].id;
  const apfel = db
    .insert(ingredient)
    .values({ name: "Apfel", dietaryClass: "vegan" })
    .returning({ id: ingredient.id })
    .all()[0].id;
  const butter = db
    .insert(ingredient)
    .values({ name: "Butter", dietaryClass: "vegetarian" })
    .returning({ id: ingredient.id })
    .all()[0].id;
  const mystery = db
    .insert(ingredient)
    .values({ name: "Würzmischung", dietaryClass: null })
    .returning({ id: ingredient.id })
    .all()[0].id;

  function addRecipe(title: string, ingIds: number[]): number {
    const rid = db
      .insert(recipe)
      .values({ title, servings: 2 })
      .returning({ id: recipe.id })
      .all()[0].id;
    const sid = db
      .insert(recipeSection)
      .values({ recipeId: rid, instructions: "" })
      .returning({ id: recipeSection.id })
      .all()[0].id;
    ingIds.forEach((iid, idx) =>
      db
        .insert(recipeIngredient)
        .values({ sectionId: sid, ingredientId: iid, sortOrder: idx })
        .run(),
    );
    return rid;
  }

  const tomatensuppe = addRecipe("Tomatensuppe", [tomate, basilikum]);
  const spaghettiBolognese = addRecipe("Spaghetti Bolognese", [tomate, hack]);
  const apfelkuchen = addRecipe("Apfelkuchen", [apfel, butter]);
  const unknownRecipe = addRecipe("Mystery-Eintopf", [mystery]);

  const veggieTag = db
    .insert(tag)
    .values({ name: "Schnell" })
    .returning({ id: tag.id })
    .all()[0].id;
  db.insert(recipeTag).values({ recipeId: tomatensuppe, tagId: veggieTag }).run();

  return { tomatensuppe, spaghettiBolognese, apfelkuchen, unknownRecipe };
}

describe("listRecipes", () => {
  let ids: Ids;
  beforeAll(async () => {
    ids = await seed();
  });

  it("empty options returns every recipe, title-sorted", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    const out = listRecipes();
    expect(out.map((r) => r.title)).toEqual([
      "Apfelkuchen",
      "Mystery-Eintopf",
      "Spaghetti Bolognese",
      "Tomatensuppe",
    ]);
  });

  it("title token matches title fuzzily", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    expect(listRecipes({ query: "tomate" }).map((r) => r.id)).toContain(
      ids.tomatensuppe,
    );
  });

  it("zutat: matches canonical ingredient", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    expect(listRecipes({ query: "zutat:basilikum" }).map((r) => r.id)).toEqual([
      ids.tomatensuppe,
    ]);
  });

  it("zutat: matches an ingredient alias", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    expect(
      listRecipes({ query: "zutat:strauchtomate" })
        .map((r) => r.id)
        .sort(),
    ).toEqual([ids.spaghettiBolognese, ids.tomatensuppe].sort());
  });

  it("- excludes a token from the result", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    const out = listRecipes({
      query: "zutat:tomate -zutat:hackfleisch",
    }).map((r) => r.id);
    expect(out).toEqual([ids.tomatensuppe]);
  });

  it("diet=vegetarian keeps vegan + vegetarian, drops meat and unknown", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    const out = listRecipes({ diet: "vegetarian" })
      .map((r) => r.id)
      .sort();
    expect(out).toEqual([ids.apfelkuchen, ids.tomatensuppe].sort());
  });

  it("diet=vegan keeps only vegan tier", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    expect(listRecipes({ diet: "vegan" }).map((r) => r.id)).toEqual([
      ids.tomatensuppe,
    ]);
  });

  it("must-tags filter applies server-side", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    expect(listRecipes({ mustTags: ["Schnell"] }).map((r) => r.id)).toEqual([
      ids.tomatensuppe,
    ]);
  });

  it("combined query + diet + must-tags", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    const out = listRecipes({
      query: "tomate",
      diet: "vegan",
      mustTags: ["Schnell"],
    });
    expect(out.map((r) => r.id)).toEqual([ids.tomatensuppe]);
  });

  it("returns dietConfidence on every item", async () => {
    const { listRecipes } = await import("@/lib/recipes/service");
    const byId = new Map(listRecipes().map((r) => [r.id, r]));
    expect(byId.get(ids.tomatensuppe)?.dietConfidence).toBe("definite");
    expect(byId.get(ids.unknownRecipe)?.dietConfidence).toBe("unknown");
  });
});

describe("createRecipe + getRecipe with alternatives", () => {
  beforeAll(async () => {
    await seed();
  });

  async function createWithAlternatives() {
    const { createRecipe } = await import("@/lib/recipes/service");
    return createRecipe({
      title: "Bohnen-Brownies",
      description: null,
      servings: 4,
      prepTimeMin: null,
      cookTimeMin: null,
      sourceUrl: null,
      photoPath: null,
      tags: [],
      sections: [
        {
          title: null,
          instructions: "",
          ingredients: [
            {
              ingredientName: "Tahin",
              ingredientId: null,
              quantity: 1,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: false,
              fixedAmount: false,
              isAlternative: false,
            },
            {
              ingredientName: "Mandelmus",
              ingredientId: null,
              quantity: 1,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: true,
              fixedAmount: false,
              isAlternative: true,
            },
            {
              ingredientName: "Sesammus",
              ingredientId: null,
              quantity: 1,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: true,
              fixedAmount: false,
              isAlternative: true,
            },
          ],
        },
      ],
    });
  }

  it("links each alternative row to the most recent primary in the same section", async () => {
    const id = await createWithAlternatives();
    const { getRecipe } = await import("@/lib/recipes/service");
    const r = getRecipe(id);
    expect(r).not.toBeNull();
    const ingredients = r!.sections[0].ingredients;
    expect(ingredients.map((i) => i.ingredientName)).toEqual([
      "Tahin",
      "Mandelmus",
      "Sesammus",
    ]);
    // Primary has no alternativeForId.
    expect(ingredients[0].alternativeForId).toBeNull();
    // Both alternatives point at the same primary id.
    expect(ingredients[1].alternativeForId).toBe(ingredients[0].id);
    expect(ingredients[2].alternativeForId).toBe(ingredients[0].id);
  });

  it("force-marks alternative rows isOptional=true even when the input claims otherwise", async () => {
    const { createRecipe, getRecipe } = await import("@/lib/recipes/service");
    const id = createRecipe({
      title: "Forced-optional alternative",
      description: null,
      servings: 1,
      prepTimeMin: null,
      cookTimeMin: null,
      sourceUrl: null,
      photoPath: null,
      tags: [],
      sections: [
        {
          title: null,
          instructions: "",
          ingredients: [
            {
              ingredientName: "Reis",
              ingredientId: null,
              quantity: 300,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: false,
              fixedAmount: false,
              isAlternative: false,
            },
            {
              ingredientName: "Naan-Brot",
              ingredientId: null,
              quantity: 1,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: false, // input lies
              fixedAmount: false,
              isAlternative: true,
            },
          ],
        },
      ],
    });
    const r = getRecipe(id);
    const alt = r!.sections[0].ingredients[1];
    expect(alt.ingredientName).toBe("Naan-Brot");
    expect(alt.isOptional).toBe(true);
  });

  it("survives an updateRecipe round-trip without losing the alternative linkage", async () => {
    const id = await createWithAlternatives();
    const { getRecipe, updateRecipe } = await import("@/lib/recipes/service");
    const before = getRecipe(id)!;
    updateRecipe(id, {
      title: before.title,
      description: before.description,
      servings: before.servings,
      prepTimeMin: before.prepTimeMin,
      cookTimeMin: before.cookTimeMin,
      sourceUrl: before.sourceUrl,
      photoPath: before.photoPath,
      tags: before.tags,
      sections: before.sections.map((s) => ({
        title: s.title,
        instructions: s.instructions,
        ingredients: s.ingredients.map((i) => ({
          ingredientName: i.ingredientName,
          ingredientId: i.ingredientId,
          quantity: i.quantity,
          unitId: i.unitId,
          displayUnit: null,
          notes: i.notes,
          isOptional: i.isOptional,
          fixedAmount: i.fixedAmount,
          isAlternative: i.alternativeForId != null,
        })),
      })),
    });
    const after = getRecipe(id)!;
    const ings = after.sections[0].ingredients;
    expect(ings.map((i) => i.ingredientName)).toEqual([
      "Tahin",
      "Mandelmus",
      "Sesammus",
    ]);
    expect(ings[0].alternativeForId).toBeNull();
    expect(ings[1].alternativeForId).toBe(ings[0].id);
    expect(ings[2].alternativeForId).toBe(ings[0].id);
  });

  it("persists an unassigned line as ingredient_id NULL without creating an article", async () => {
    const { db } = await import("@/db");
    const { ingredient } = await import("@/db/schema");
    const { createRecipe, getRecipe } = await import("@/lib/recipes/service");
    const before = db.select().from(ingredient).all().length;
    const id = createRecipe({
      title: "Gazpacho mit Resten",
      description: null,
      servings: 4,
      prepTimeMin: null,
      cookTimeMin: null,
      sourceUrl: null,
      photoPath: null,
      tags: [],
      sections: [
        {
          title: null,
          instructions: "",
          ingredients: [
            {
              ingredientName: "übrige gehackte Gazpacho-Zutaten",
              ingredientId: null,
              unassigned: true,
              quantity: 2,
              unitId: null,
              displayUnit: null,
              notes: "zum Garnieren",
              isOptional: false,
              fixedAmount: false,
              isAlternative: false,
            },
          ],
        },
      ],
    });
    // No new article row was created for the free-text line.
    expect(db.select().from(ingredient).all().length).toBe(before);
    const r = getRecipe(id)!;
    const line = r.sections[0].ingredients[0];
    expect(line.ingredientId).toBeNull();
    expect(line.canonicalIngredientName).toBeNull();
    expect(line.ingredientName).toBe("übrige gehackte Gazpacho-Zutaten");
    // Unassigned lines are pure text: a stale amount from before the unlink
    // is dropped at save time, the note survives.
    expect(line.quantity).toBeNull();
    expect(line.notes).toBe("zum Garnieren");
  });

  it("clears amount and unit when saving an unassigned line", async () => {
    const { db } = await import("@/db");
    const { recipeIngredient, unit } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { createRecipe, getRecipe } = await import("@/lib/recipes/service");
    const elId = db
      .insert(unit)
      .values({ name: "EL", dimension: "volume" })
      .returning({ id: unit.id })
      .all()[0].id;
    const id = createRecipe({
      title: "Unlink behält keine Menge",
      description: null,
      servings: 2,
      prepTimeMin: null,
      cookTimeMin: null,
      sourceUrl: null,
      photoPath: null,
      tags: [],
      sections: [
        {
          title: null,
          instructions: "",
          ingredients: [
            {
              // The row was unlinked in the editor, but the draft still
              // carries the amount/unit from the earlier parse.
              ingredientName: "ein Schuss Weißwein",
              ingredientId: null,
              unassigned: true,
              quantity: 2,
              unitId: elId,
              displayUnit: "EL",
              notes: null,
              isOptional: false,
              fixedAmount: false,
              isAlternative: false,
            },
          ],
        },
      ],
    });
    const view = getRecipe(id)!.sections[0].ingredients[0];
    expect(view.quantity).toBeNull();
    expect(view.unitId).toBeNull();
    expect(view.unitName).toBeNull();
    expect(view.unitLabel).toBeNull();
    // The clearing happens at persistence time, not only in the view.
    const stored = db
      .select()
      .from(recipeIngredient)
      .where(eq(recipeIngredient.id, view.id))
      .all()[0];
    expect(stored.quantity).toBeNull();
    expect(stored.unitId).toBeNull();
    expect(stored.displayUnit).toBeNull();
  });

  it("hides a stale amount/unit on unassigned lines persisted before the clearing fix", async () => {
    const { db } = await import("@/db");
    const { recipe, recipeSection, recipeIngredient, unit } = await import(
      "@/db/schema"
    );
    const { getRecipe } = await import("@/lib/recipes/service");
    const gId = db
      .insert(unit)
      .values({ name: "g", dimension: "mass" })
      .returning({ id: unit.id })
      .all()[0].id;
    const rid = db
      .insert(recipe)
      .values({ title: "Altbestand", servings: 2 })
      .returning({ id: recipe.id })
      .all()[0].id;
    const sid = db
      .insert(recipeSection)
      .values({ recipeId: rid, instructions: "" })
      .returning({ id: recipeSection.id })
      .all()[0].id;
    // Legacy row: unlinked before the save path cleared amount/unit, so the
    // stale values are still stored.
    db.insert(recipeIngredient)
      .values({
        sectionId: sid,
        ingredientId: null,
        displayName: "Reste vom Buffet",
        quantity: 200,
        unitId: gId,
        displayUnit: "g",
        sortOrder: 0,
      })
      .run();
    const line = getRecipe(rid)!.sections[0].ingredients[0];
    expect(line.ingredientId).toBeNull();
    expect(line.quantity).toBeNull();
    expect(line.unitId).toBeNull();
    expect(line.unitName).toBeNull();
    expect(line.unitLabel).toBeNull();
  });

  it("preserves an unassigned line across an updateRecipe round-trip", async () => {
    const { createRecipe, getRecipe, updateRecipe } = await import(
      "@/lib/recipes/service"
    );
    const id = createRecipe({
      title: "Round-trip Reste",
      description: null,
      servings: 2,
      prepTimeMin: null,
      cookTimeMin: null,
      sourceUrl: null,
      photoPath: null,
      tags: [],
      sections: [
        {
          title: null,
          instructions: "",
          ingredients: [
            {
              ingredientName: "Reste vom Vortag",
              ingredientId: null,
              unassigned: true,
              quantity: null,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: false,
              fixedAmount: false,
              isAlternative: false,
            },
          ],
        },
      ],
    });
    const before = getRecipe(id)!;
    updateRecipe(id, {
      title: before.title,
      description: before.description,
      servings: before.servings,
      prepTimeMin: before.prepTimeMin,
      cookTimeMin: before.cookTimeMin,
      sourceUrl: before.sourceUrl,
      photoPath: before.photoPath,
      tags: before.tags,
      sections: before.sections.map((s) => ({
        title: s.title,
        instructions: s.instructions,
        ingredients: s.ingredients.map((i) => ({
          ingredientName: i.ingredientName,
          ingredientId: i.ingredientId,
          unassigned: i.ingredientId == null,
          quantity: i.quantity,
          unitId: i.unitId,
          displayUnit: null,
          notes: i.notes,
          isOptional: i.isOptional,
          fixedAmount: i.fixedAmount,
          isAlternative: i.alternativeForId != null,
        })),
      })),
    });
    const after = getRecipe(id)!;
    expect(after.sections[0].ingredients[0].ingredientId).toBeNull();
    expect(after.sections[0].ingredients[0].ingredientName).toBe(
      "Reste vom Vortag",
    );
  });

  it("ignores unassigned lines when deriving the recipe diet", async () => {
    const { db } = await import("@/db");
    const { ingredient } = await import("@/db/schema");
    const { createRecipe, getRecipe } = await import("@/lib/recipes/service");
    const veganId = db
      .insert(ingredient)
      .values({ name: "Gurke", dietaryClass: "vegan" })
      .returning({ id: ingredient.id })
      .all()[0].id;
    const id = createRecipe({
      title: "Diet mit Reste",
      description: null,
      servings: 2,
      prepTimeMin: null,
      cookTimeMin: null,
      sourceUrl: null,
      photoPath: null,
      tags: [],
      sections: [
        {
          title: null,
          instructions: "",
          ingredients: [
            {
              ingredientName: "Gurke",
              ingredientId: veganId,
              quantity: 1,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: false,
              fixedAmount: false,
              isAlternative: false,
            },
            {
              ingredientName: "übrige Reste",
              ingredientId: null,
              unassigned: true,
              quantity: null,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: false,
              fixedAmount: false,
              isAlternative: false,
            },
          ],
        },
      ],
    });
    const r = getRecipe(id)!;
    // The unassigned line (unknown dietary class) must not drag the recipe
    // down to "probably vegan" — only the real vegan ingredient counts.
    expect(r.isVegan).toBe(true);
    expect(r.dietConfidence).toBe("definite");
  });

  it("an alternative with no preceding primary in the section is promoted to primary instead", async () => {
    const { createRecipe, getRecipe } = await import("@/lib/recipes/service");
    const id = createRecipe({
      title: "Orphan alternative",
      description: null,
      servings: 1,
      prepTimeMin: null,
      cookTimeMin: null,
      sourceUrl: null,
      photoPath: null,
      tags: [],
      sections: [
        {
          title: null,
          instructions: "",
          ingredients: [
            {
              ingredientName: "Orphan",
              ingredientId: null,
              quantity: 1,
              unitId: null,
              displayUnit: null,
              notes: null,
              isOptional: true,
              fixedAmount: false,
              isAlternative: true,
            },
          ],
        },
      ],
    });
    const r = getRecipe(id);
    expect(r!.sections[0].ingredients[0].alternativeForId).toBeNull();
  });
});

describe("createRecipe persists rich new-ingredient defaults", () => {
  beforeAll(async () => {
    await seed();
  });

  it("creates the new ingredient with default unit, conversion, alias and excluded supermarket", async () => {
    const { db } = await import("@/db");
    const { ingredient, unit, supermarket } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { createRecipe } = await import("@/lib/recipes/service");
    const { getIngredientDetail } = await import(
      "@/lib/stammdaten/ingredient/service"
    );

    const stueck = db
      .insert(unit)
      .values({ name: "Stück", dimension: "count", factor: 1 })
      .returning({ id: unit.id })
      .all()[0].id;
    const zehe = db
      .insert(unit)
      .values({ name: "Zehe", dimension: "count", factor: 1 })
      .returning({ id: unit.id })
      .all()[0].id;
    const rewe = db
      .insert(supermarket)
      .values({ name: "REWE" })
      .returning({ id: supermarket.id })
      .all()[0].id;

    createRecipe({
      title: "Knoblauch-Pasta",
      description: null,
      servings: 2,
      prepTimeMin: null,
      cookTimeMin: null,
      sourceUrl: null,
      photoPath: null,
      tags: [],
      sections: [
        {
          title: null,
          instructions: "",
          ingredients: [
            {
              ingredientName: "Knoblauch",
              ingredientId: null,
              quantity: 2,
              unitId: zehe,
              displayUnit: null,
              notes: null,
              isOptional: false,
              fixedAmount: false,
              isAlternative: false,
            },
          ],
        },
      ],
      newIngredientDefaults: [
        {
          name: "Knoblauch",
          defaultCategoryId: null,
          dietaryClass: "vegan",
          excludeFromShoppingList: false,
          isEquipment: false,
          aliases: ["Knoblauchzehe"],
          aliasUnitDefaults: [
            { aliasName: "Knoblauchzehe", unitId: zehe, unitDisplay: null },
          ],
          aliasDisplayNames: {},
          conversions: [
            { fromUnitId: stueck, toUnitId: zehe, factor: 10, isContainer: true },
          ],
          defaultUnitId: zehe,
          defaultUnitDisplay: null,
          excludedSupermarketIds: [rewe],
        },
      ],
    });

    const row = db
      .select({ id: ingredient.id })
      .from(ingredient)
      .where(eq(ingredient.name, "Knoblauch"))
      .get();
    expect(row).toBeTruthy();
    const detail = getIngredientDetail(row!.id)!;
    expect(detail.defaultUnitId).toBe(zehe);
    expect(detail.aliases).toContain("Knoblauchzehe");
    expect(detail.conversions).toHaveLength(1);
    expect(detail.conversions[0]).toMatchObject({
      fromUnitId: stueck,
      toUnitId: zehe,
      factor: 10,
      isContainer: true,
    });
    expect(detail.excludedSupermarkets.map((s) => s.id)).toContain(rewe);
    expect(detail.aliasUnitDefaults.find((d) => d.aliasName === "Knoblauchzehe")?.unitId).toBe(zehe);
  });
});

describe("needsUpdate flag + filter", () => {
  let ids: Ids;
  beforeAll(async () => {
    ids = await seed();
  });

  it("defaults to false and round-trips through getRecipe", async () => {
    const { getRecipe } = await import("@/lib/recipes/service");
    expect(getRecipe(ids.tomatensuppe)!.needsUpdate).toBe(false);
  });

  it("setRecipeNeedsUpdate flips the flag; listRecipes exposes it", async () => {
    const { setRecipeNeedsUpdate, getRecipe, listRecipes } = await import(
      "@/lib/recipes/service"
    );
    expect(setRecipeNeedsUpdate(ids.spaghettiBolognese, true)).toBe(true);
    expect(getRecipe(ids.spaghettiBolognese)!.needsUpdate).toBe(true);
    const byId = new Map(listRecipes().map((r) => [r.id, r]));
    expect(byId.get(ids.spaghettiBolognese)?.needsUpdate).toBe(true);
    expect(byId.get(ids.tomatensuppe)?.needsUpdate).toBe(false);
  });

  it("setRecipeNeedsUpdate returns false for a missing recipe", async () => {
    const { setRecipeNeedsUpdate } = await import("@/lib/recipes/service");
    expect(setRecipeNeedsUpdate(999_999, true)).toBe(false);
  });

  it("needsUpdate filter keeps only flagged recipes", async () => {
    const { setRecipeNeedsUpdate, listRecipes } = await import(
      "@/lib/recipes/service"
    );
    setRecipeNeedsUpdate(ids.spaghettiBolognese, true);
    setRecipeNeedsUpdate(ids.apfelkuchen, true);
    const out = listRecipes({ needsUpdate: true })
      .map((r) => r.id)
      .sort();
    expect(out).toEqual([ids.spaghettiBolognese, ids.apfelkuchen].sort());
  });

  it("needsUpdate filter composes with other filters", async () => {
    const { setRecipeNeedsUpdate, listRecipes } = await import(
      "@/lib/recipes/service"
    );
    setRecipeNeedsUpdate(ids.tomatensuppe, true);
    setRecipeNeedsUpdate(ids.spaghettiBolognese, true);
    // Only the flagged AND vegan one survives.
    const out = listRecipes({ needsUpdate: true, diet: "vegan" }).map(
      (r) => r.id,
    );
    expect(out).toEqual([ids.tomatensuppe]);
  });
});

describe("needs-update reason + flagged ingredient lines", () => {
  let ids: Ids;
  beforeAll(async () => {
    ids = await seed();
  });

  async function lines(recipeId: number) {
    const { getRecipe } = await import("@/lib/recipes/service");
    return getRecipe(recipeId)!.sections.flatMap((s) => s.ingredients);
  }

  it("stores the reason and marks only the given lines of this recipe", async () => {
    const { setRecipeNeedsUpdate, getRecipe } = await import("@/lib/recipes/service");
    const [tomate] = await lines(ids.tomatensuppe);
    const [foreign] = await lines(ids.apfelkuchen);
    expect(
      setRecipeNeedsUpdate(ids.tomatensuppe, true, {
        note: "  Menge stimmt nicht  ",
        recipeIngredientIds: [tomate.id, foreign.id],
      }),
    ).toBe(true);
    const view = getRecipe(ids.tomatensuppe)!;
    expect(view.needsUpdate).toBe(true);
    expect(view.needsUpdateNote).toBe("Menge stimmt nicht");
    expect(view.sections[0].ingredients.map((i) => i.needsUpdate)).toEqual([true, false]);
    // A line id from another recipe is ignored.
    expect((await lines(ids.apfelkuchen)).some((i) => i.needsUpdate)).toBe(false);
  });

  it("appends a further reason, skips blanks and repeats", async () => {
    const { setRecipeNeedsUpdate, getRecipe, listRecipes } = await import(
      "@/lib/recipes/service"
    );
    setRecipeNeedsUpdate(ids.tomatensuppe, true, { note: "Foto fehlt" });
    setRecipeNeedsUpdate(ids.tomatensuppe, true, { note: "   " });
    setRecipeNeedsUpdate(ids.tomatensuppe, true, { note: "Foto fehlt" });
    expect(getRecipe(ids.tomatensuppe)!.needsUpdateNote).toBe(
      "Menge stimmt nicht\nFoto fehlt",
    );
    const listed = listRecipes({ needsUpdate: true }).find((r) => r.id === ids.tomatensuppe);
    expect(listed?.needsUpdateNote).toBe("Menge stimmt nicht\nFoto fehlt");
  });

  it("an edit keeps the flagged line when the editor sends it back", async () => {
    const { getRecipe, updateRecipe } = await import("@/lib/recipes/service");
    const view = getRecipe(ids.tomatensuppe)!;
    updateRecipe(ids.tomatensuppe, {
      title: view.title,
      description: view.description,
      servings: view.servings,
      prepTimeMin: view.prepTimeMin,
      cookTimeMin: view.cookTimeMin,
      sourceUrl: view.sourceUrl,
      photoPath: view.photoPath,
      tags: view.tags,
      sections: view.sections.map((s) => ({
        title: s.title,
        instructions: s.instructions,
        ingredients: s.ingredients.map((i) => ({
          ingredientName: i.ingredientName,
          ingredientId: i.ingredientId,
          quantity: i.quantity,
          unitId: i.unitId,
          displayUnit: null,
          notes: i.notes,
          isOptional: i.isOptional,
          fixedAmount: i.fixedAmount,
          needsUpdate: i.needsUpdate,
        })),
      })),
    });
    expect((await lines(ids.tomatensuppe)).map((i) => i.needsUpdate)).toEqual([true, false]);
  });

  it("clearing drops flag, reason and every line mark", async () => {
    const { setRecipeNeedsUpdate, getRecipe } = await import("@/lib/recipes/service");
    expect(setRecipeNeedsUpdate(ids.tomatensuppe, false)).toBe(true);
    const view = getRecipe(ids.tomatensuppe)!;
    expect(view.needsUpdate).toBe(false);
    expect(view.needsUpdateNote).toBeNull();
    expect(view.sections[0].ingredients.some((i) => i.needsUpdate)).toBe(false);
  });
});

describe("listRecipes sort", () => {
  let ids: Ids;
  beforeAll(async () => {
    ids = await seed();
    const { db } = await import("@/db");
    const { mealPlan, recipe } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { addDays, todayIso } = await import("@/lib/meal-plans/dates");
    const today = todayIso();
    // created: Spaghetti oldest … Mystery newest. Times: Apfelkuchen 60,
    // Tomatensuppe 25, Spaghetti 40, Mystery none.
    const meta: Array<[number, number, number | null, number | null]> = [
      [ids.spaghettiBolognese, 100, 10, 30],
      [ids.tomatensuppe, 200, 5, 20],
      [ids.apfelkuchen, 300, 60, null],
      [ids.unknownRecipe, 400, null, null],
    ];
    for (const [id, createdAt, prep, cook] of meta) {
      db.update(recipe)
        .set({ createdAt, updatedAt: 1000 - createdAt, prepTimeMin: prep, cookTimeMin: cook })
        .where(eq(recipe.id, id))
        .run();
    }
    db.delete(mealPlan).run();
    db.insert(mealPlan)
      .values([
        { recipeId: ids.tomatensuppe, date: addDays(today, -2) },
        { recipeId: ids.apfelkuchen, date: addDays(today, -10) },
        // Leftover days and future plans don't count as "cooked".
        { recipeId: ids.apfelkuchen, date: addDays(today, -1), isLeftover: true },
        { recipeId: ids.spaghettiBolognese, date: addDays(today, 3) },
      ])
      .run();
  });

  afterAll(async () => {
    const { db } = await import("@/db");
    const { mealPlan } = await import("@/db/schema");
    db.delete(mealPlan).run();
  });

  async function titles(sort: string, query?: string) {
    const { listRecipes } = await import("@/lib/recipes/service");
    const { parseRecipeSort } = await import("@/lib/recipes/sort");
    return listRecipes({ sort: parseRecipeSort(sort), query }).map((r) => r.title);
  }

  it("name descending", async () => {
    expect(await titles("name:desc")).toEqual([
      "Tomatensuppe",
      "Spaghetti Bolognese",
      "Mystery-Eintopf",
      "Apfelkuchen",
    ]);
  });

  it("created, both directions", async () => {
    const newest = [
      "Mystery-Eintopf",
      "Apfelkuchen",
      "Tomatensuppe",
      "Spaghetti Bolognese",
    ];
    expect(await titles("created:desc")).toEqual(newest);
    expect(await titles("created:asc")).toEqual([...newest].reverse());
  });

  it("updated descending", async () => {
    expect(await titles("updated:desc")).toEqual([
      "Spaghetti Bolognese",
      "Tomatensuppe",
      "Apfelkuchen",
      "Mystery-Eintopf",
    ]);
  });

  it("time keeps recipes without a time last in both directions", async () => {
    expect(await titles("time:asc")).toEqual([
      "Tomatensuppe",
      "Spaghetti Bolognese",
      "Apfelkuchen",
      "Mystery-Eintopf",
    ]);
    expect(await titles("time:desc")).toEqual([
      "Apfelkuchen",
      "Spaghetti Bolognese",
      "Tomatensuppe",
      "Mystery-Eintopf",
    ]);
  });

  it("cooked: never-cooked first ascending, most recent first descending", async () => {
    expect(await titles("cooked:asc")).toEqual([
      "Mystery-Eintopf",
      "Spaghetti Bolognese",
      "Apfelkuchen",
      "Tomatensuppe",
    ]);
    expect(await titles("cooked:desc")).toEqual([
      "Tomatensuppe",
      "Apfelkuchen",
      "Mystery-Eintopf",
      "Spaghetti Bolognese",
    ]);
  });

  it("an explicit sort applies to search results too", async () => {
    expect(await titles("created:asc", "zutat:tomate")).toEqual([
      "Spaghetti Bolognese",
      "Tomatensuppe",
    ]);
    expect(await titles("created:desc", "zutat:tomate")).toEqual([
      "Tomatensuppe",
      "Spaghetti Bolognese",
    ]);
  });
});

describe("parseRecipeSort", () => {
  it("falls back to the default and fills in a missing direction", async () => {
    const { parseRecipeSort, DEFAULT_RECIPE_SORT } = await import("@/lib/recipes/sort");
    expect(parseRecipeSort(null)).toEqual(DEFAULT_RECIPE_SORT);
    expect(parseRecipeSort("bogus:asc")).toEqual(DEFAULT_RECIPE_SORT);
    expect(parseRecipeSort("created")).toEqual({ key: "created", dir: "desc" });
    expect(parseRecipeSort("time:desc")).toEqual({ key: "time", dir: "desc" });
  });
});
