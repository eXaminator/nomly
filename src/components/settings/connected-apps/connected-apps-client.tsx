"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bot, Loader2, Unplug } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { ConnectedApp } from "@/lib/auth/connected-apps";

/** Short labels for the nomly scopes an app holds. */
const ACCESS_LABEL: Record<string, string> = {
  "nomly:read": "Lesen",
  "nomly:write": "Ändern",
  "nomly:admin": "Verwalten",
};

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium" });

type Props = { initial: ConnectedApp[] };

export function ConnectedAppsClient({ initial }: Props) {
  const router = useRouter();
  const [apps, setApps] = React.useState(initial);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setApps(initial), [initial]);
  const [candidate, setCandidate] = React.useState<ConnectedApp | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function confirmDisconnect() {
    if (!candidate) return;
    setError(null);
    setBusyId(candidate.id);
    try {
      const res = await fetch(`/api/v1/connected-apps/${encodeURIComponent(candidate.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`Trennen fehlgeschlagen (HTTP ${res.status}).`);
      setApps((prev) => prev.filter((a) => a.id !== candidate.id));
      setCandidate(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fehler");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p className="rounded-[var(--radius)] border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 px-3 py-2 text-sm text-[var(--color-danger)]">
          {error}
        </p>
      ) : null}

      {apps.length === 0 ? (
        <div className="rounded-[var(--radius)] border border-dashed border-[var(--color-border)] px-6 py-12 text-center text-sm text-[var(--color-muted-fg)]">
          Keine Apps verbunden. Wenn du nomly z. B. in Claude als Connector
          hinzufügst und den Zugriff erlaubst, erscheint die App hier.
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--color-border)] overflow-hidden rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-card)]">
          {apps.map((app) => (
            <li key={app.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
              <div className="flex flex-1 items-center gap-3">
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                >
                  <Bot className="size-4" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{app.name}</span>
                    {app.scopes
                      .filter((s) => s in ACCESS_LABEL)
                      .map((s) => (
                        <Badge key={s} variant={s === "nomly:read" ? "outline" : "warning"}>
                          {ACCESS_LABEL[s]}
                        </Badge>
                      ))}
                  </span>
                  <span className="truncate text-xs text-[var(--color-muted-fg)]">
                    Verbunden seit {dateFormat.format(app.connectedAt)}
                    {app.uri ? ` · ${hostOf(app.uri)}` : ""}
                  </span>
                </div>
              </div>
              <div className="flex items-center">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-[var(--color-danger)]"
                  disabled={busyId === app.id}
                  onClick={() => setCandidate(app)}
                >
                  {busyId === app.id ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Unplug className="size-4" />
                  )}
                  Trennen
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {candidate ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="disconnect-app-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          onClick={() => setCandidate(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-xl"
          >
            <h3 id="disconnect-app-title" className="text-lg font-semibold">
              App trennen?
            </h3>
            <p className="mt-2 text-sm text-[var(--color-muted-fg)]">
              „{candidate.name}“ verliert sofort den Zugriff auf nomly. Um sie
              wieder zu nutzen, musst du den Zugriff in der App neu erlauben.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => setCandidate(null)}
                disabled={busyId !== null}
              >
                Abbrechen
              </Button>
              <Button variant="danger" onClick={confirmDisconnect} disabled={busyId !== null}>
                {busyId !== null ? "Trenne…" : "Trennen"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function hostOf(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}
