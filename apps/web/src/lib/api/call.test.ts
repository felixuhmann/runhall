import { api } from "@company/shared";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { call, fillPath } from "./call.ts";
import { codeOf } from "./refusal.ts";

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
    expect(fillPath(api.people.changeRole.path, { workspaceId, userId })).toBe(
      `/api/workspaces/${workspaceId}/members/${userId}`,
    );
  });

  it("keeps a value inside its own segment", () => {
    expect(fillPath("/api/workspaces/:workspaceId", { workspaceId: "../me?x=1" })).toBe(
      "/api/workspaces/..%2Fme%3Fx%3D1",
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
    const member = await call(api.people.changeRole, {
      param: { workspaceId, userId },
      json: { role: "admin" },
    });
    expect(member.role).toBe("admin");
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: "PATCH", body: '{"role":"admin"}' });
  });

  it("accepts an empty answer where the contract returns nothing", async () => {
    answer(204, "");
    expect(await call(api.people.remove, { param: { workspaceId, userId } })).toBeNull();
  });

  it("carries the problem code", async () => {
    for (const [status, code] of [
      [409, "seats_full"],
      [429, "too_many_emails"],
    ] as const) {
      answer(status, JSON.stringify({ error: code }));
      const error: unknown = await call(api.accounts.me, {}).catch((error: unknown) => error);
      expect(codeOf(error)).toBe(code);
    }
  });

  it.each([
    ["an HTML error page", 502, "<h1>Bad gateway</h1>"],
    ["an unknown code", 418, '{"error":"teapot"}'],
    ["a success that breaks the contract", 200, '{"user":null}'],
  ])("fails without a code on %s", async (_, status, body) => {
    answer(status, body);
    const error: unknown = await call(api.accounts.me, {}).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect(codeOf(error)).toBeUndefined();
  });

  it("rejects when a value cannot stand in an address", async () => {
    const fetch = answer(200, "null");
    const param = { workspaceId, userId: "\uD800" };
    await expect(call(api.people.remove, { param })).rejects.toThrow(URIError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not compile when it disagrees with the contract", () => {
    const param = { workspaceId, number: "1" };
    const label = { workspaceId, labelId: userId };
    const wrong = [
      // @ts-expect-error -- the path has a number too
      () => call(api.issues.read, { param: { workspaceId } }),
      // @ts-expect-error -- the path has no such name
      () => call(api.issues.read, { param: { ...param, labelId: userId } }),
      // @ts-expect-error -- it needs to know which one
      () => call(api.issues.read, {}),
      // @ts-expect-error -- it takes no body
      () => call(api.issues.read, { param, json: { since: null } }),
      // @ts-expect-error -- it takes nothing at all
      () => call(api.accounts.me, { json: {} }),
      // @ts-expect-error -- it needs a body
      () => call(api.labels.rename, { param: label }),
      // @ts-expect-error -- the body has a name
      () => call(api.labels.rename, { param: label, json: { title: "Bug" } }),
      // @ts-expect-error -- the answer has no title
      async () => (await call(api.accounts.me, {})) satisfies { title: string },
      // @ts-expect-error -- a file is no JSON, so the browser downloads it itself
      () => call(api.files.download, { param: { workspaceId, fileId: userId } }),
    ];
    expect(wrong).toHaveLength(9);
  });
});
