import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/env", () => ({ env: { BASE_URL: "https://nomly.example" } }));
import { GET } from "@/app/api/auth/login/route";
describe("legacy login", () => {
  it("redirects to /login on BASE_URL", () => {
    const res = GET(new Request("https://0.0.0.0:3000/api/auth/login?next=%2Fplan"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://nomly.example/login?next=%2Fplan");
  });
  it("drops an off-site next", () => {
    const res = GET(new Request("https://0.0.0.0:3000/api/auth/login?next=https%3A%2F%2Fevil.test"));
    expect(new URL(res.headers.get("location")!).searchParams.get("next")).not.toContain("evil");
  });
});
