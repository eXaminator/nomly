/**
 * Where the server listens and, in development, under which URL the browser
 * reaches it — derived from the environment the process was started in.
 *
 * Production (Docker): `PORT` / `HOSTNAME` from the image, `BASE_URL` from the
 * deployment. Nothing here changes that.
 *
 * Development under Paseo: Paseo picks the port (`PASEO_PORT`, from its
 * configured service port range) and the bind address (`HOST`). When the host
 * exposes that range to the browser directly (`DEV_PORT_RANGE`, optionally
 * with the public hostname `DEV_PUBLIC_HOST`), the server binds every
 * interface and its public URL is `http://<DEV_PUBLIC_HOST>:<port>` — which
 * then has to be `BASE_URL`, because the login callback, cookies and the
 * dev-origin check all hang off it. Without `DEV_PORT_RANGE` it is Paseo's
 * own service URL (`PASEO_URL`), as before.
 *
 * Reads only the process environment, not .env files: the result is written
 * to `process.env.BASE_URL` before Next loads .env.local, so it wins over the
 * BASE_URL there (Next never overrides variables already set, also not when
 * it reloads .env files during development).
 */

import { createServer } from "node:net";

export type ListenPlan = {
  port: number;
  hostname: string;
  /** The URL the browser uses, when it differs from what .env.local says. */
  publicUrl?: string;
};

type Env = Record<string, string | undefined>;

function parseRange(value: string | undefined): { start: number; end: number } | null {
  const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(value ?? "");
  if (!m) return null;
  const start = Number(m[1]);
  const end = Number(m[2]);
  return start <= end ? { start, end } : null;
}

/** Whether nothing listens on `port` yet (on all interfaces). */
export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "0.0.0.0", () => probe.close(() => resolve(true)));
  });
}

const PICK_ATTEMPTS = 20;

/**
 * Decide port, bind address and public URL. Under Paseo the port is Paseo's
 * (`PASEO_PORT`); `PORT` overrides it. Started by hand on a host with
 * `DEV_PORT_RANGE` and no port given, a random free port from the range is
 * taken, since several projects and worktrees run side by side.
 */
export async function planListen(
  env: Env,
  dev: boolean,
  portFree: (port: number) => Promise<boolean> = isPortFree,
): Promise<ListenPlan> {
  const given = env.PORT ?? env.PASEO_PORT;
  if (!dev) return { port: Number.parseInt(given ?? "3000", 10), hostname: env.HOSTNAME ?? "0.0.0.0" };

  const range = parseRange(env.DEV_PORT_RANGE);
  let port = given !== undefined ? Number.parseInt(given, 10) : undefined;
  if (range && port === undefined) {
    const size = range.end - range.start + 1;
    const attempts = Math.min(PICK_ATTEMPTS, size);
    // Random start, then onward (wrapping): no port is tried twice.
    const offset = Math.floor(Math.random() * size);
    for (let i = 0; i < attempts && port === undefined; i++) {
      const candidate = range.start + ((offset + i) % size);
      if (await portFree(candidate)) port = candidate;
    }
    if (port === undefined) {
      throw new Error(
        `No free port found in DEV_PORT_RANGE ${env.DEV_PORT_RANGE} after ${attempts} attempts.`,
      );
    }
  }
  port ??= 3000;

  if (range && port >= range.start && port <= range.end) {
    const host = env.DEV_PUBLIC_HOST?.trim() || "localhost";
    return { port, hostname: "0.0.0.0", publicUrl: `http://${host}:${port}` };
  }

  // Paseo without a direct port range: its bind address and service URL.
  // By hand: whatever HOSTNAME says (as before), BASE_URL from .env.local.
  const hostname = env.HOST ?? env.HOSTNAME ?? "0.0.0.0";
  return env.PASEO_URL ? { port, hostname, publicUrl: env.PASEO_URL } : { port, hostname };
}
