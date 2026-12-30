import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vite-plus/test";
import { computer, tokenIn } from "../../test/signs-in.ts";
import { loginFilesIn } from "./login.ts";

describe("the token", () => {
  it("is gone when a renewal comes back without the plan", async () => {
    const { api, folder, signIn } = await computer();
    await signIn();
    await tokenIn(folder, "a");
    const { scope } = api.signIn;
    api.signIn.scope = "openid profile offline_access";
    expect(await tokenIn(folder, "a")).toBeNull();
    expect(await tokenIn(folder, "b")).toBeNull();
    api.signIn.scope = scope;
    await signIn();
    expect(api.signIn.authorized.at(-1)?.get("prompt")).toBe("consent");
    expect(await tokenIn(folder, "c")).toEqual(expect.any(String));
  });

  it("is renewed once for several turns, near its end or when OpenAI refused it", async () => {
    const { api, folder, signIn } = await computer();
    api.signIn.lasts = 60;
    await signIn();
    api.signIn.lasts = 3600;
    const renewals = () =>
      api.signIn.granted.filter((it) => it.get("grant_type") === "refresh_token").length;
    const turns = ["a", "b", "c", "d"];
    const first = await Promise.all(turns.map((turn) => tokenIn(folder, turn)));
    expect([new Set(first).size, renewals()]).toEqual([1, 1]);
    // Two of them were refused at the same time.
    const second = await Promise.all([tokenIn(folder, "a"), tokenIn(folder, "b")]);
    expect(second[0]).not.toBe(first[0]);
    expect([new Set(second).size, renewals()]).toEqual([1, 2]);
  });

  it("stays while OpenAI is out of reach, and is gone once it refuses to renew it", async () => {
    const { api, folder, signIn } = await computer();
    await signIn();
    await tokenIn(folder, "a");
    api.signIn.refreshError = { status: 503, error: "server_error" };
    await expect(tokenIn(folder, "a")).rejects.toThrow("503");
    expect(await tokenIn(folder, "b")).toEqual(expect.any(String));
    api.signIn.refreshError = { status: 400, error: "invalid_grant" };
    expect(await tokenIn(folder, "b")).toBeNull();
    expect(await tokenIn(folder, "c")).toBeNull();
    expect(await readFile(loginFilesIn(folder)[0] ?? "", "latin1")).not.toContain("LEAK-refresh");
  });
});
