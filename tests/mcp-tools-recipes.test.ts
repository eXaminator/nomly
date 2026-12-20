import { callTool, isOffered } from "./_helpers/mcp";
import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

type Recipe = {
  id: number;
  title: string;
  tags: string[];
  isFavorite: boolean;
  needsUpdate: boolean;
  needsUpdateNote: string | null;
  reminders: { daysBefore: number; text: string }[];
  sections: { title: string | null; ingredients: { id: number; ingredientName: string; quantity: number | null }[] }[];
};

async function getRecipe(id: number): Promise<Recipe> {
  const res = await callTool("recipe_get", { id });
  expect(res.isError, res.text).toBeFalsy();
  return res.json as Recipe;
}

/** Answer every outgoing fetch with this HTML page. */
function stubPage(html: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } })),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("MCP recipe and photo tools", { timeout: 120_000 }, () => {
  let recipeId: number;

  it("creates a recipe from a minimal body", async () => {
    const res = await callTool("recipe_create", {
      title: "Zwiebelsuppe",
      servings: 4,
      tags: ["Suppe"],
      sections: [
        {
          instructions: "Zwiebeln schneiden.\nAnschwitzen.",
          ingredients: [
            { ingredientName: "Zwiebel", quantity: 4, rawLine: "4 Zwiebeln" },
            { ingredientName: "Salz", fixedAmount: true },
          ],
        },
      ],
    });
    expect(res.isError, res.text).toBeFalsy();
    recipeId = (res.json as { id: number }).id;
    const recipe = await getRecipe(recipeId);
    expect(recipe.title).toBe("Zwiebelsuppe");
    expect(recipe.tags).toEqual(["Suppe"]);
    expect(recipe.sections[0].ingredients.map((i) => i.ingredientName)).toEqual(["Zwiebel", "Salz"]);
  });

  it("rejects an invalid recipe body", async () => {
    const res = await callTool("recipe_create", { title: "Leer", servings: 2, sections: [] });
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/invalid arguments/);
  });

  it("replaces a recipe with recipe_update", async () => {
    const before = await getRecipe(recipeId);
    const res = await callTool("recipe_update", {
      id: recipeId,
      title: "Französische Zwiebelsuppe",
      description: null,
      servings: 2,
      prepTimeMin: 15,
      cookTimeMin: 40,
      sourceUrl: null,
      photoPath: null,
      tags: ["Suppe", "Frankreich"],
      sections: [
        {
          title: null,
          instructions: "Zwiebeln karamellisieren.",
          ingredients: before.sections[0].ingredients.map((i) => ({
            ingredientName: i.ingredientName,
            quantity: i.quantity,
          })),
        },
      ],
      reminders: [{ daysBefore: 1, hour: 18, text: "Brühe kaufen" }],
    });
    expect(res.isError, res.text).toBeFalsy();
    const after = await getRecipe(recipeId);
    expect(after.title).toBe("Französische Zwiebelsuppe");
    expect(after.tags.sort()).toEqual(["Frankreich", "Suppe"]);
    expect(after.reminders).toMatchObject([{ daysBefore: 1, text: "Brühe kaufen" }]);
  });

  it("sets favorite and needs-update flags", async () => {
    let res = await callTool("recipe_flags", { id: recipeId, flag: "favorite", value: true });
    expect(res.isError, res.text).toBeFalsy();
    res = await callTool("recipe_flags", {
      id: recipeId,
      flag: "needsUpdate",
      value: true,
      note: "Mengen prüfen",
    });
    expect(res.isError, res.text).toBeFalsy();
    const recipe = await getRecipe(recipeId);
    expect(recipe.isFavorite).toBe(true);
    expect(recipe.needsUpdate).toBe(true);
    expect(recipe.needsUpdateNote).toContain("Mengen prüfen");

    const bad = await callTool("recipe_flags", { id: recipeId, flag: "favorite", value: false, note: "x" });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/HTTP 400/);
  });

  it("imports a recipe page into an unsaved draft", async () => {
    stubPage(`<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: "Pfannkuchen",
      recipeYield: "2",
      recipeIngredient: ["200 g Mehl", "2 Eier"],
      recipeInstructions: "Alles verrühren und ausbacken.",
    })}</script></head><body></body></html>`);
    const res = await callTool("recipe_import_url", { url: "https://example.test/pfannkuchen" });
    expect(res.isError, res.text).toBeFalsy();
    const draft = res.json as { title: string; sections: { ingredients: { name: string }[] }[] };
    expect(draft.title).toBe("Pfannkuchen");
    expect(draft.sections.flatMap((s) => s.ingredients.map((i) => i.name))).toEqual(
      expect.arrayContaining(["Eier"]),
    );
    const list = await callTool("recipes_search", { query: "Pfannkuchen" });
    expect((list.json as { recipes: unknown[] }).recipes).toHaveLength(0);
  });

  it("records failed imports and lists, gets and removes them", async () => {
    stubPage("<html><body>kein Rezept</body></html>");
    for (const path of ["a", "b"]) {
      const res = await callTool("recipe_import_url", { url: `https://example.test/${path}` });
      expect(res.isError).toBe(true);
      expect(res.text).toMatch(/HTTP 422/);
    }
    const bad = await callTool("recipe_import_url", { url: "kein link" });
    expect(bad.text).toMatch(/invalid arguments/);

    const list = await callTool("recipe_import_failures", { action: "list" });
    const failures = (list.json as { failures: { id: number; url: string }[] }).failures;
    expect(failures.map((f) => f.url).sort()).toEqual(["https://example.test/a", "https://example.test/b"]);

    const one = await callTool("recipe_import_failures", { action: "get", id: failures[0].id });
    expect((one.json as { url: string }).url).toBe(failures[0].url);
    const missingId = await callTool("recipe_import_failures", { action: "get" });
    expect(missingId.text).toMatch(/HTTP 400.*needs `id`/);

    const del = await callTool("recipe_import_failures_remove", { action: "delete", id: failures[0].id });
    expect(del.isError, del.text).toBeFalsy();
    const clear = await callTool("recipe_import_failures_remove", { action: "clear" });
    expect(clear.json).toEqual({ ok: true, removed: 1 });
    const empty = await callTool("recipe_import_failures");
    expect((empty.json as { failures: unknown[] }).failures).toEqual([]);
  });

  it("scans for re-parse changes and manages mutes", async () => {
    const scan = await callTool("recipe_reparse_scan", { action: "scan" });
    expect(scan.isError, scan.text).toBeFalsy();
    expect(scan.json).toHaveProperty("entries");

    const mute = await callTool("recipe_reparse", { action: "mute", recipeId, rawLine: "4 Zwiebeln" });
    expect(mute.isError, mute.text).toBeFalsy();
    const muteId = (mute.json as { id: number }).id;
    const mutes = await callTool("recipe_reparse_scan", { action: "mutes" });
    expect((mutes.json as { mutes: { id: number }[] }).mutes.map((m) => m.id)).toContain(muteId);

    expect((await callTool("recipe_reparse", { action: "unmute", id: muteId })).isError).toBeFalsy();
    await callTool("recipe_reparse", { action: "mute", recipeId });
    expect((await callTool("recipe_reparse", { action: "unmute_all" })).isError).toBeFalsy();
    const none = await callTool("recipe_reparse_scan", { action: "mutes" });
    expect((none.json as { mutes: unknown[] }).mutes).toEqual([]);
  });

  it("applies re-parsed rows and reports stale groups", async () => {
    const recipe = await getRecipe(recipeId);
    const row = recipe.sections[0].ingredients[0];
    const rows = [
      {
        ingredientName: "Zwiebel",
        quantity: 5,
        unitId: null,
        displayUnit: null,
        notes: "rot",
        isOptional: false,
        fixedAmount: false,
        rawLine: "5 rote Zwiebeln",
      },
    ];
    const ok = await callTool("recipe_reparse", {
      action: "apply",
      recipes: [{ recipeId, replacements: [{ replaceRowIds: [row.id], rows }] }],
    });
    expect(ok.isError, ok.text).toBeFalsy();
    expect(ok.json).toMatchObject({ updatedRecipes: 1, updatedGroups: 1 });
    const after = await getRecipe(recipeId);
    expect(after.sections[0].ingredients[0]).toMatchObject({ ingredientName: "Zwiebel", quantity: 5 });

    const stale = await callTool("recipe_reparse", {
      action: "apply",
      recipes: [{ recipeId, replacements: [{ replaceRowIds: [row.id], rows }] }],
    });
    expect(stale.text).toMatch(/HTTP 409/);
    const missing = await callTool("recipe_reparse", { action: "apply" });
    expect(missing.text).toMatch(/HTTP 400/);
  });

  it("uploads a photo from base64 and returns it as image content", async () => {
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 200, g: 80, b: 20 } },
    })
      .png()
      .toBuffer();
    const up = await callTool("photo_upload", { base64: png.toString("base64"), mimeType: "image/png" });
    expect(up.isError, up.text).toBeFalsy();
    const path = (up.json as { path: string }).path;
    expect(path).toMatch(/^photos\/[a-f0-9-]{36}\.webp$/);

    const img = await callTool("photo_get", { path });
    expect(img.content[0]).toMatchObject({ type: "image", mimeType: "image/webp" });
    const byName = await callTool("photo_get", { path: path.slice("photos/".length) });
    expect(byName.content[0].type).toBe("image");

    expect((await callTool("photo_get", { path: "photos/nope.webp" })).text).toMatch(/HTTP 404/);
    expect((await callTool("photo_upload", {})).text).toMatch(/HTTP 400/);
    const notImage = await callTool("photo_upload", { base64: Buffer.from("hallo").toString("base64") });
    expect(notImage.text).toMatch(/HTTP 415/);
  });

  it("deletes a recipe, but not while it is planned", async () => {
    const planned = await callTool("meal_plan_add", { recipeId, date: "2026-12-24" });
    expect(planned.isError, planned.text).toBeFalsy();
    const refused = await callTool("recipe_delete", { id: recipeId });
    expect(refused.text).toMatch(/HTTP 409: .*Wochenplan/);
    const mealId = (planned.json as { id: number }).id;
    expect((await callTool("meal_plan_delete", { id: mealId })).isError).toBeFalsy();

    const res = await callTool("recipe_delete", { id: recipeId });
    expect(res.isError, res.text).toBeFalsy();
    expect((await callTool("recipe_get", { id: recipeId })).text).toMatch(/HTTP 404/);
    expect((await callTool("recipe_delete", { id: recipeId })).text).toMatch(/HTTP 404/);
  });

  it("offers the write tools only with nomly:write", async () => {
    const write = [
      "recipe_create",
      "recipe_update",
      "recipe_delete",
      "recipe_flags",
      "recipe_import_url",
      "recipe_import_failures_remove",
      "recipe_reparse",
      "photo_upload",
    ];
    for (const name of write) {
      expect(await isOffered(name, ["nomly:read"]), name).toBe(false);
      expect(await isOffered(name, ["nomly:write"]), name).toBe(true);
    }
    for (const name of ["recipe_import_failures", "recipe_reparse_scan", "photo_get"]) {
      expect(await isOffered(name, ["nomly:read"]), name).toBe(true);
    }
  });

  it("covers only endpoints that exist", async () => {
    const { apiEndpoints } = await import("@/lib/mcp/route-inventory");
    const { recipeTools } = await import("@/lib/mcp/tools/recipes");
    const { photoTools } = await import("@/lib/mcp/tools/photos");
    const endpoints = new Set(apiEndpoints());
    const covered = [...recipeTools, ...photoTools].flatMap((t) => t.covers);
    for (const c of covered) expect(endpoints.has(c), c).toBe(true);
    expect(new Set(covered).size).toBe(covered.length);
    const mine = [...endpoints].filter((e) => / \/(recipes|photos)(\/|$)/.test(e));
    expect(covered.sort()).toEqual(mine.sort());
  });
});
