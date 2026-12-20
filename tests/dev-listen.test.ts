import { describe, it, expect } from "vitest";

import { planListen } from "@/lib/dev-listen";

const free = async () => true;

describe("planListen", () => {
  it("leaves production alone", async () => {
    expect(await planListen({ PORT: "3000", HOSTNAME: "0.0.0.0", DEV_PORT_RANGE: "20100-20199" }, false)).toEqual({
      port: 3000,
      hostname: "0.0.0.0",
    });
  });

  it("serves Paseo's port on all interfaces under the public host when the range is exposed", async () => {
    const env = {
      PASEO_PORT: "20142",
      HOST: "127.0.0.1",
      PASEO_URL: "http://localhost:20142",
      DEV_PORT_RANGE: "20100-20199",
      DEV_PUBLIC_HOST: "dev.example.test",
    };
    expect(await planListen(env, true)).toEqual({
      port: 20142,
      hostname: "0.0.0.0",
      publicUrl: "http://dev.example.test:20142",
    });
    const noHost: Record<string, string | undefined> = { ...env, DEV_PUBLIC_HOST: undefined };
    expect((await planListen(noHost, true)).publicUrl).toBe("http://localhost:20142");
  });

  it("keeps today's behaviour without a range", async () => {
    expect(await planListen({ PASEO_PORT: "4100", HOST: "127.0.0.1", PASEO_URL: "http://localhost:4100" }, true)).toEqual({
      port: 4100,
      hostname: "127.0.0.1",
      publicUrl: "http://localhost:4100",
    });
    expect(await planListen({}, true)).toEqual({ port: 3000, hostname: "0.0.0.0" });
  });

  it("treats an explicit port outside the range as not exposed", async () => {
    expect(await planListen({ PORT: "3000", DEV_PORT_RANGE: "20100-20199" }, true)).toEqual({
      port: 3000,
      hostname: "0.0.0.0",
    });
  });

  it("picks a random free port from the range when none is given, skipping busy ones", async () => {
    const busy = new Set([20100, 20101]);
    const tried: number[] = [];
    const plan = await planListen({ DEV_PORT_RANGE: "20100-20102", DEV_PUBLIC_HOST: "h" }, true, async (p) => {
      tried.push(p);
      return !busy.has(p);
    });
    expect(plan).toEqual({ port: 20102, hostname: "0.0.0.0", publicUrl: "http://h:20102" });
    expect(tried.every((p) => p >= 20100 && p <= 20102)).toBe(true);
  });

  it("gives up with a clear error when the range is full", async () => {
    await expect(planListen({ DEV_PORT_RANGE: "20100-20101" }, true, async () => false)).rejects.toThrow(
      /No free port found in DEV_PORT_RANGE 20100-20101/,
    );
  });

  it("ignores a malformed range", async () => {
    expect(await planListen({ PASEO_PORT: "5000", DEV_PORT_RANGE: "nope" }, true, free)).toEqual({
      port: 5000,
      hostname: "0.0.0.0",
    });
  });
});

describe("mcpAvailable", () => {
  it("needs HTTPS or a loopback BASE_URL", async () => {
    const { mcpAvailable } = await import("@/lib/auth/server");
    const before = process.env.BASE_URL;
    try {
      for (const [url, ok] of [
        ["https://nomly.example.test", true],
        ["http://localhost:3000", true],
        ["http://127.0.0.1:20142", true],
        ["http://dev.example.test:20142", false],
      ] as const) {
        process.env.BASE_URL = url;
        expect(mcpAvailable(), url).toBe(ok);
      }
    } finally {
      process.env.BASE_URL = before;
    }
  });
});
