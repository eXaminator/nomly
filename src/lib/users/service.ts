import { asc, eq } from "drizzle-orm";

import { db } from "@/db";
import { user } from "@/db/schema";

export type UserRow = typeof user.$inferSelect;

export type UserListItem = { id: string; name: string };

export function listUsers(): UserListItem[] {
  return db
    .select({ id: user.id, name: user.name })
    .from(user)
    .orderBy(asc(user.name))
    .all();
}

/**
 * Remove a user; their sessions, Authentik account link and favorites cascade
 * away, their purchases keep the record without the name. Returns false when
 * no row matched. Logging in again creates them afresh.
 */
export function removeUser(id: string): boolean {
  return db.delete(user).where(eq(user.id, id)).run().changes > 0;
}
