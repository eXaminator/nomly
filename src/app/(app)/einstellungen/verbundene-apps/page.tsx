import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { ConnectedAppsClient } from "@/components/settings/connected-apps/connected-apps-client";
import { listConnectedApps } from "@/lib/auth/connected-apps";
import { getCurrentUser } from "@/lib/users/current";

export const dynamic = "force-dynamic";

export const metadata = { title: "Verbundene Apps" };

export default async function ConnectedAppsPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login?next=/einstellungen/verbundene-apps");
  const initial = listConnectedApps(me.id);
  return (
    <>
      <div className="flex flex-col gap-2">
        <Link
          href="/einstellungen"
          className="inline-flex w-fit items-center gap-1 text-sm text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
        >
          <ChevronLeft className="size-4" />
          Einstellungen
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Verbundene Apps</h1>
        <p className="text-[var(--color-muted-fg)]">
          Apps wie Claude, denen du über den MCP-Zugang von nomly erlaubt hast,
          in deinem Namen zu lesen oder zu ändern. Die Liste gilt nur für dich.
        </p>
      </div>
      <div className="mt-6">
        <ConnectedAppsClient initial={initial} />
      </div>
    </>
  );
}
