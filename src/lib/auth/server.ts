import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { genericOAuth } from "better-auth/plugins";
import { db } from "../../db/index.ts";
import * as schema from "../../db/schema.ts";
import { env } from "../env.ts";

/**
 * The provider id of the Authentik login — part of the OAuth callback path
 * (`/api/auth/callback/authentik`, registered in Authentik) and the
 * `account.provider_id` of every user.
 */
export const AUTHENTIK_PROVIDER_ID = "authentik";

const DAY_SEC = 60 * 60 * 24;

/**
 * Authentication: better-auth, with Authentik as the only way in.
 *
 * No local passwords — `emailAndPassword` stays off, and the only provider is
 * Authentik via OIDC discovery. better-auth owns `user`, `session`, `account`
 * and `verification` (see `db/schema.ts`). Imported by the Next app and by
 * `server.mts` (WebSocket upgrades), so it sticks to relative `.ts` imports.
 *
 * Built on first use, not at import: the config reads the environment, and
 * `next build` (and every test that merely imports a route) has none.
 */
function createAuth() {
  return betterAuth({
    baseURL: env.BASE_URL,
    secret: env.SESSION_SECRET,
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    session: {
      // A sliding 30-day window: a session expires after 30 days without use,
      // and any request at least a day after the last extension pushes the
      // expiry out again — the same inactivity timeout the app always had.
      expiresIn: 30 * DAY_SEC,
      updateAge: DAY_SEC,
    },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId: AUTHENTIK_PROVIDER_ID,
            discoveryUrl: new URL(
              ".well-known/openid-configuration",
              env.OIDC_ISSUER.endsWith("/") ? env.OIDC_ISSUER : `${env.OIDC_ISSUER}/`,
            ).toString(),
            clientId: env.OIDC_CLIENT_ID,
            clientSecret: env.OIDC_CLIENT_SECRET,
            scopes: ["openid", "profile", "email", "offline_access"],
            pkce: true,
            // Authentik is the source of truth for name and email: refresh them
            // from the claims on every login.
            overrideUserInfo: true,
          },
        ],
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Auth["$Infer"]["Session"];

let instance: Auth | undefined;

export function getAuth(): Auth {
  instance ??= createAuth();
  return instance;
}
