import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import Database from "better-sqlite3";
import { makeSignature } from "better-auth/crypto";

import { E2E_CONFIG } from "./config.ts";

/**
 * Builds the world the e2e run needs: a disposable database with enough data to
 * look at, and a signed-in browser state.
 *
 * Auth is solved without touching production code: a better-auth session is a
 * `session` row plus a cookie carrying its token signed with the app secret, so
 * we insert a real user + session into the e2e database and sign the cookie
 * with the same secret the app boots with — no test-only bypass in the app, and
 * no IdP is contacted (the user has no Authentik tokens to refresh).
 */
function run(script: string, env: Record<string, string>): void {
  execFileSync("node", [script], {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
}

const SESSION_TTL_SEC = 60 * 60 * 24 * 30;

async function mintStorageState(dbPath: string): Promise<void> {
  const now = Date.now();
  const token = randomBytes(24).toString("base64url");
  const db = new Database(dbPath);
  try {
    db.prepare(
      "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
    ).run("e2e-user", "E2E", "e2e@nomly.test", now, now);
    db.prepare(
      "INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run("e2e-session", token, "e2e-user", now + SESSION_TTL_SEC * 1000, now, now);
  } finally {
    db.close();
  }
  const signature = await makeSignature(token, E2E_CONFIG.sessionSecret);

  mkdirSync(dirname(E2E_CONFIG.storageStatePath), { recursive: true });
  writeFileSync(
    E2E_CONFIG.storageStatePath,
    JSON.stringify(
      {
        cookies: [
          {
            name: "better-auth.session_token",
            value: encodeURIComponent(`${token}.${signature}`),
            domain: "127.0.0.1",
            path: "/",
            httpOnly: true,
            secure: false,
            sameSite: "Lax",
            expires: Math.floor(now / 1000) + SESSION_TTL_SEC,
          },
        ],
        origins: [],
      },
      null,
      2,
    ),
  );
}

/** A handful of shopping rows, so the offline list has something to render. */
function seedShoppingList(dbPath: string): void {
  const db = new Database(dbPath);
  try {
    const ingredients = db
      .prepare("SELECT id FROM ingredient ORDER BY id LIMIT 4")
      .all() as { id: number }[];
    if (ingredients.length === 0) {
      throw new Error("e2e seed produced no ingredients to shop for");
    }
    const insert = db.prepare(
      "INSERT INTO shopping_item (ingredient_id, quantity, checked, sort_order) VALUES (?, ?, 0, ?)",
    );
    ingredients.forEach((row, i) => insert.run(row.id, i + 1, i));
  } finally {
    db.close();
  }
}

/** The embed-scoped token the /embed/** specs pass as `?k=`. */
function seedEmbedToken(dbPath: string): void {
  const db = new Database(dbPath);
  try {
    db.prepare(
      "INSERT INTO api_token (name, token_hash, scope) VALUES (?, ?, 'embed')",
    ).run(
      "e2e-embed",
      createHash("sha256").update(E2E_CONFIG.embedToken).digest("hex"),
    );
  } finally {
    db.close();
  }
}

export default async function globalSetup(): Promise<void> {
  const dbPath = resolve(E2E_CONFIG.databaseUrl);
  for (const suffix of ["", "-shm", "-wal"]) {
    rmSync(`${dbPath}${suffix}`, { force: true });
  }
  mkdirSync(dirname(dbPath), { recursive: true });

  const env = { DATABASE_URL: E2E_CONFIG.databaseUrl };
  run("scripts/migrate.mts", env);
  run("scripts/seed.ts", env);
  seedShoppingList(dbPath);
  seedEmbedToken(dbPath);
  await mintStorageState(dbPath);
}
