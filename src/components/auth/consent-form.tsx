"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";

/**
 * Allow / deny for the OAuth consent page. Sends the signed authorization
 * request (this page's query) back to better-auth, which answers with where to
 * go next — the MCP client's redirect URI, with a code or an access_denied.
 */
export function ConsentForm() {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function answer(accept: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept, oauth_query: window.location.search.slice(1) }),
      });
      const body = (await res.json().catch(() => null)) as { url?: string } | null;
      if (!res.ok || !body?.url) throw new Error(String(res.status));
      window.location.assign(body.url);
    } catch {
      setError("Das hat nicht geklappt. Bitte starte die Verbindung in der Anwendung neu.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-3">
        <Button variant="outline" className="flex-1" disabled={busy} onClick={() => answer(false)}>
          Ablehnen
        </Button>
        <Button className="flex-1" disabled={busy} onClick={() => answer(true)}>
          Erlauben
        </Button>
      </div>
      {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}
    </div>
  );
}
