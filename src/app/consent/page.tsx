import { eq } from "drizzle-orm";

import { ConsentForm } from "@/components/auth/consent-form";
import { db } from "@/db";
import { oauthClient } from "@/db/schema";
import { SCOPE_LABELS, scopeList } from "@/lib/auth/scope-labels";
import { getCurrentUser } from "@/lib/users/current";

export const dynamic = "force-dynamic";
export const metadata = { title: "Zugriff erlauben" };

/**
 * OAuth consent for MCP clients. better-auth sends the user here (signed in)
 * with the signed authorization request in the query; the form answers it via
 * POST /api/auth/oauth2/consent, which verifies that signature.
 */
export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const clientId = one("client_id");
  const client = clientId
    ? db
        .select({ name: oauthClient.name, uri: oauthClient.uri })
        .from(oauthClient)
        .where(eq(oauthClient.clientId, clientId))
        .get()
    : undefined;
  const me = await getCurrentUser();
  const scopes = scopeList(one("scope"));
  const clientName = client?.name ?? clientId ?? "Unbekannte Anwendung";

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-[var(--color-muted-fg)]">nomly</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {clientName} möchte auf nomly zugreifen
        </h1>
        {client?.uri ? (
          <p className="text-sm text-[var(--color-muted-fg)] break-all">{client.uri}</p>
        ) : null}
        {me ? (
          <p className="text-sm text-[var(--color-muted-fg)]">
            Angemeldet als {me.name} ({me.email})
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">Die Anwendung darf dann:</p>
        <ul className="flex flex-col gap-1.5 rounded-[var(--radius)] border border-[var(--color-border)] p-4 text-sm">
          {scopes.map((s) => (
            <li key={s} className="flex gap-2">
              <span aria-hidden>•</span>
              <span>{SCOPE_LABELS[s] ?? s}</span>
            </li>
          ))}
        </ul>
      </div>
      {clientId ? (
        <ConsentForm />
      ) : (
        <p className="text-sm text-[var(--color-danger)]">
          Diese Anfrage ist unvollständig. Bitte starte die Verbindung in der Anwendung neu.
        </p>
      )}
    </main>
  );
}
