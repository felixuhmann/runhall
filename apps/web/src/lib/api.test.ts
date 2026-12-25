import { endpoints } from "@company/shared";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { call, callAuth, codeOf, fillPath, reasonOf } from "./api.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const userId = "7c0a4c0e-41a5-4b1e-8f0e-2f7a9f5f8d11";

function answer(status: number, body: string) {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(new Response(status === 204 ? null : body, { status })),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fillPath", () => {
  it("fills every parameter", () => {
    expect(fillPath(endpoints.changeRole.path, { workspaceId, userId })).toBe(
      `/api/workspaces/${workspaceId}/members/${userId}`,
    );
  });

  it("keeps a value inside its own segment", () => {
    expect(fillPath("/api/workspaces/:workspaceId", { workspaceId: "../me?x=1" })).toBe(
      "/api/workspaces/..%2Fme%3Fx%3D1",
    );
  });

  it("refuses an empty value", () => {
    expect(() => fillPath("/api/workspaces/:workspaceId", { workspaceId: "" })).toThrow(
      "Missing workspaceId",
    );
  });
});

describe("call", () => {
  it("sends the input and returns the checked output", async () => {
    const fetch = answer(
      200,
      JSON.stringify({
        userId,
        name: "Ana",
        email: "ana@forma.example",
        role: "admin",
        joinedAt: "2026-12-25T10:00:00.000Z",
      }),
    );
    const member = await call(endpoints.changeRole, { workspaceId, userId }, { role: "admin" });
    expect(member.role).toBe("admin");
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: "PATCH", body: '{"role":"admin"}' });
  });

  it("accepts an empty answer where the contract returns nothing", async () => {
    answer(204, "");
    expect(await call(endpoints.removeMember, { workspaceId, userId }, null)).toBeNull();
  });

  it("carries the problem code", async () => {
    for (const [status, code] of [
      [409, "seats_full"],
      [429, "too_many_emails"],
    ] as const) {
      answer(status, JSON.stringify({ error: code }));
      const error: unknown = await call(endpoints.me, {}, null).catch((error: unknown) => error);
      expect(codeOf(error)).toBe(code);
    }
  });

  it.each([
    ["an HTML error page", 502, "<h1>Bad gateway</h1>"],
    ["an unknown code", 418, '{"error":"teapot"}'],
    ["a success that breaks the contract", 200, '{"user":null}'],
  ])("fails without a code on %s", async (_, status, body) => {
    answer(status, body);
    const error: unknown = await call(endpoints.me, {}, null).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect(codeOf(error)).toBeUndefined();
  });
});

describe("callAuth", () => {
  it.each([
    [401, '{"code":"INVALID_EMAIL_OR_PASSWORD","message":""}', "INVALID_EMAIL_OR_PASSWORD"],
    [429, '{"message":"Too many requests."}', "too_many_requests"],
    [500, "", undefined],
  ])("reads the reason from a %i", async (status, body, reason) => {
    answer(status, body);
    const error: unknown = await callAuth("sign-up/email", {}).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect(reasonOf(error)).toBe(reason);
    expect(codeOf(error)).toBeUndefined();
  });
});
