import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { codeOf, reasonOf } from "@/lib/api/refusal";
import { callAuth } from "./auth.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("callAuth", () => {
  it.each([
    [
      401,
      '{"code":"INVALID_EMAIL_OR_PASSWORD","message":""}',
      "INVALID_EMAIL_OR_PASSWORD",
      undefined,
    ],
    [429, '{"message":"Too many requests."}', "too_many_requests", "too_many_requests"],
    [500, "", undefined, undefined],
  ])("reads the reason from a %i", async (status, body, reason, code) => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(body, { status })));
    const error: unknown = await callAuth("sign-up/email", {}).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect(reasonOf(error)).toBe(reason);
    expect(codeOf(error)).toBe(code);
  });
});
