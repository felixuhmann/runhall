import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it, onTestFinished } from "vite-plus/test";
import { replaceLogin, savingLate } from "../../test/codex.ts";
import { startOpenAi } from "../../test/openai.ts";
import { signInTo } from "./server.ts";
import { accountIn, changeLogin, loginFilesIn, signInsIn, signOut, tokenFor } from "./login.ts";
import type { ChatGptLogin } from "./login.ts";
import { saveDevice } from "../device/folder.ts";
import { thisHost } from "../system/host.ts";

const press = (at: string, button: string, form: Record<string, string> = {}) =>
  fetch(at + button, { method: "POST", body: new URLSearchParams(form) });
const agree = { background: "yes" };
/** As a turn that begins now gets its token. */
const tokenIn = async (folder: string, turn: string) => {
  const account = await accountIn(folder);
  return account && tokenFor(folder, turn, account);
};

async function computer() {
  const api = await startOpenAi(() => ({ text: "Hello" }));
  const data = await mkdtemp(resolve(tmpdir(), "runhall-sign-in-"));
  onTestFinished(async () => {
    api.stop();
    await rm(data, { recursive: true, force: true });
  });
  const host = { ...thisHost(), data, hasDesktop: false, chatGpt: api.endpoints };
  const id = randomUUID();
  const device = { origin: "https://runhall.example", key: "key" };
  const folder = await saveDevice(host, id, device, new Uint8Array());

  /** Runs the command. `at` is the address of its page. */
  async function open() {
    const said: Array<string> = [];
    const stop = new AbortController();
    const link = Promise.withResolvers<string>();
    const over = signInTo(host, id, {
      signal: stop.signal,
      say: (line) => {
        said.push(line);
        const [found] = /http:\/\/127\S+\/$/mu.exec(line) ?? [];
        if (found) {
          link.resolve(found);
        }
      },
    });
    over.catch(link.reject);
    onTestFinished(async () => {
      stop.abort();
      await over.catch(() => undefined);
    });
    return { at: await link.promise, said, over, stop };
  }
  const login = () =>
    changeLogin<ChatGptLogin | null>(folder, (now) => Promise.resolve({ next: now, result: now }));
  /** Signs in, and returns what the page says. */
  async function signIn(form: Record<string, string> = agree) {
    const { at, over, stop } = await open();
    const page = await press(at, "start", form);
    const words = await page.text();
    if (page.ok) {
      await over;
    } else {
      stop.abort();
    }
    return words;
  }
  return { api, folder, open, login, signIn };
}

describe("signing in to ChatGPT", () => {
  it("asks for the consent first, and tells OpenAI once that this is Runhall", async () => {
    const { api, folder, open, login } = await computer();
    const { at, said, over } = await open();
    const page = await (await fetch(at)).text();
    expect(page).toContain("Continue with ChatGPT");
    expect(page).toMatch(/<input type="checkbox" name="background" value="yes" required>/u);
    expect(await (await press(at, "start")).text()).toContain("Runhall needs the box");
    expect(api.signIn.authorized).toEqual([]);

    const done = await (await press(at, "start", agree)).text();
    expect(done).toContain("You’re using your ChatGPT plan");
    await over;
    expect(said.at(-1)).toContain("https://chatgpt.com/settings/usage");
    const [asked] = api.signIn.authorized;
    expect(Object.fromEntries(asked ?? [])).toMatchObject({
      client_id: "dynamic_agent_client",
      agent_name_hint: "Runhall",
      ext_agent_host_id: expect.stringMatching(/^urn:uuid:/u) as unknown,
      redirect_uri: expect.stringMatching(
        /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/u,
      ) as unknown,
      code_challenge_method: "S256",
    });
    const saved = await login();
    expect(saved?.accounts["user-1"]?.consentedAt).toEqual(expect.any(String));
    expect(await tokenIn(folder, "a turn")).toBe(saved?.tokens?.access);
    const { mode } = await stat(loginFilesIn(folder)[0] ?? "");
    expect(mode & 0o077).toBe(0);
  });

  it("keeps this computer and its app through signing out, and changes the account only when told", async () => {
    const { api, folder, open, login, signIn } = await computer();
    await signIn();
    const before = await login();
    const { at, over } = await open();
    expect(await (await fetch(at)).text()).toContain("signed in as user-1@example.com");
    expect(await (await press(at, "sign-out")).text()).toContain("You’re signed out");
    await over;
    expect(api.signIn.revoked).toHaveLength(1);
    expect(await tokenIn(folder, "a turn")).toBeNull();

    await signIn();
    const [, again] = api.signIn.authorized;
    expect(again?.get("client_id")).toBe(before?.client?.id);
    expect(again?.get("ext_agent_host_id")).toBe(before?.hostId);
    expect(again?.has("agent_name_hint")).toBe(false);

    await signOut(folder);
    api.signIn.subject = "user-2";
    expect(await signIn()).toContain("another ChatGPT account");
    expect(await tokenIn(folder, "a turn")).toBeNull();
    // The box was for the other account.
    expect(await signIn({})).toContain("Runhall needs the box");
    expect(await signIn()).toContain("You’re using your ChatGPT plan");
    expect((await login())?.client?.subject).toBe("user-2");
  });

  it.each(["sign-out", "switch-off"])(
    "says on the page that ChatGPT did not hear of it: %s",
    async (button) => {
      const { api, folder, open, signIn } = await computer();
      await signIn();
      const { at, said, over } = await open();
      api.signIn.isOutOfReach = true;
      const page = await (await press(at, button)).text();
      const words = "also disconnect Runhall in your ChatGPT settings";
      expect(page).toContain("signed out");
      expect(page).toContain("ChatGPT did not confirm it");
      expect(page).toMatch(/<a href="https:\/\/chatgpt\.com\/settings[^>]*>ChatGPT settings<\/a>/u);
      await over;
      expect(said.at(-1)).toContain(words);
      expect(await tokenIn(folder, "a turn")).toBeNull();
    },
  );

  it("welcomes an account once, and keeps its consent until someone switches it off", async () => {
    const { api, folder, open, login, signIn } = await computer();
    expect(await signIn()).toContain("You’re using your ChatGPT plan");
    const before = await login();
    await signOut(folder);

    const { at, stop, over } = await open();
    const page = await (await fetch(at)).text();
    expect(page).toContain("Runhall may also use your plan while you are away");
    expect(page).toContain("Switch it off");
    expect(page).not.toContain("checkbox");
    stop.abort();
    await over;
    const again = await signIn({});
    expect(again).toContain("You’re signed in again");
    expect(again).not.toContain("You’re using your ChatGPT plan");
    // ChatGPT does not ask again either.
    expect(api.signIn.authorized.at(-1)?.has("prompt")).toBe(false);
    expect((await login())?.accounts).toEqual(before?.accounts);

    const other = await open();
    expect(await (await fetch(other.at)).text()).toContain("Switch it off");
    expect(await (await press(other.at, "switch-off")).text()).toContain("switched off");
    await other.over;
    expect(api.signIn.revoked).toHaveLength(2);
    expect(await tokenIn(folder, "a turn")).toBeNull();
    expect(await signIn({})).toContain("Runhall needs the box");
    expect(await signIn()).toContain("You’re signed in again");
  });

  it.for<[string, (api: Awaited<ReturnType<typeof startOpenAi>>) => void, string]>([
    ["someone says no", ({ signIn }) => (signIn.isRefused = true), "You did not allow it"],
    ["the answer is for another sign-in", ({ signIn }) => (signIn.nonce = "x"), "was not for this"],
    [
      "the plan is left out",
      ({ signIn }) => (signIn.scope = "openid profile"),
      "did not allow Runhall to use your ChatGPT plan",
    ],
  ])("saves no token when %s", async ([, change, words]) => {
    const { api, folder, signIn } = await computer();
    change(api);
    expect(await signIn()).toContain(words);
    expect(await tokenIn(folder, "a turn")).toBeNull();
  });

  it("asks ChatGPT for the plan again after someone left it out, and then says welcome", async () => {
    const { api, signIn } = await computer();
    const { scope } = api.signIn;
    api.signIn.scope = "openid profile";
    await signIn();
    api.signIn.scope = scope;
    expect(await signIn()).toContain("You’re using your ChatGPT plan");
    expect(api.signIn.authorized.at(-1)?.get("prompt")).toBe("consent");
  });

  it("takes no answer that it did not ask for, and shows its page to nobody else", async () => {
    const { folder, open } = await computer();
    const { at } = await open();
    const callback = new URL("/auth/callback?code=x&state=x&client_id=oaiapp_x", at);
    expect((await fetch(callback)).status).toBe(400);
    expect((await fetch(new URL("/", at))).status).toBe(404);
    expect(await tokenIn(folder, "a turn")).toBeNull();
  });

  it("keeps the address of its page from who guesses, and the sign-in under way", async () => {
    const { api, folder, open } = await computer();
    const { at, over } = await open();
    const start = await fetch(at + "start", {
      method: "POST",
      body: new URLSearchParams(agree),
      redirect: "manual",
    });
    const guess = await fetch(new URL("/auth/callback?code=x&state=x&client_id=oaiapp_x", at));
    const page = await guess.text();
    expect(page).toContain("This sign-in is over");
    expect(page).not.toContain(new URL(at).pathname);
    expect(page).not.toContain("<form");
    // The person is still at ChatGPT and comes back.
    const back = await fetch(start.headers.get("location") ?? "");
    expect(await back.text()).toContain("You’re using your ChatGPT plan");
    await over;
    expect(api.signIn.granted).toHaveLength(1);
    expect(await tokenIn(folder, "a turn")).toEqual(expect.any(String));
  });
});

/** What is new each time has a name instead. */
const steady = (page: string, at: string) =>
  page
    .replaceAll(new URL(at).pathname, "/<secret>/")
    .replaceAll(/agreed to that on [^.]+\./gu, "agreed to that on <date>.");

describe("the pages of the sign-in", () => {
  it("are these", async () => {
    const { api, open, signIn } = await computer();
    const pages: Record<string, string> = {};
    const styles = new Set<string>();
    const keep = async (name: string, at: string, answer: Promise<Response>) => {
      const page = steady(await (await answer).text(), at);
      pages[name] = page.replace(/<style>[^]*<\/style>/u, (style) => {
        styles.add(style);
        return "<the style>";
      });
    };
    const first = await open();
    await keep("nobody is signed in", first.at, fetch(first.at));
    await keep("without the box", first.at, press(first.at, "start"));
    await keep("signed in for the first time", first.at, press(first.at, "start", agree));
    await first.over;
    const second = await open();
    await keep("someone is signed in", second.at, fetch(second.at));
    await keep("signed out", second.at, press(second.at, "sign-out"));
    await second.over;
    const third = await open();
    await keep("the account agreed before", third.at, fetch(third.at));
    await keep("signed in again", third.at, press(third.at, "start"));
    await third.over;
    const fourth = await open();
    await keep("switched off", fourth.at, press(fourth.at, "switch-off"));
    await fourth.over;
    for (const button of ["sign-out", "switch-off"]) {
      await signIn();
      const { at, over } = await open();
      api.signIn.isOutOfReach = true;
      await keep(button + ", and ChatGPT did not hear of it", at, press(at, button));
      await over;
      api.signIn.isOutOfReach = false;
    }
    expect([...styles, pages]).toMatchSnapshot();
  });

  it("show words from elsewhere as words", async () => {
    const { api, open, signIn } = await computer();
    api.signIn.subject = `<script>alert("a&b")</script>`;
    await signIn();
    const { at } = await open();
    const page = await (await fetch(at)).text();
    expect(page).not.toContain("<script>");
    expect(page).toMatch(
      /&\S+;script&\S+;alert\(&\S+;a&\S+;b&\S+;\)&\S+;\/script&\S+;@example\.com/u,
    );
  });

  it("stay out of every cache and frame, and say to nobody where they are", async () => {
    const { open } = await computer();
    const { at } = await open();
    const answers = [await fetch(at), await press(at, "start")];
    expect(answers.map(({ status }) => status)).toEqual([200, 400]);
    for (const { headers } of answers) {
      expect(Object.fromEntries(headers)).toMatchObject({
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "x-frame-options": "DENY",
      });
    }
    const leaves = await fetch(at + "start", {
      method: "POST",
      body: new URLSearchParams(agree),
      redirect: "manual",
    });
    expect([leaves.status, leaves.headers.get("referrer-policy")]).toEqual([303, "no-referrer"]);
  });

  it("answer only what they have themselves", async () => {
    const { open } = await computer();
    const { at } = await open();
    const asked = [
      fetch(new URL("/", at)),
      fetch(at + "start"),
      fetch(at + "other"),
      press(at, ""),
      press(new URL("/", at).href, "start", agree),
      press(new URL("/", at).href, "sign-out"),
    ];
    for (const answer of await Promise.all(asked)) {
      expect([answer.status, await answer.text()]).toEqual([404, ""]);
    }
  });
});

const OLD = "an-older-LEAK-token";
/** A broken one is removed, which is as good as an empty one. */
const fileOf = (folder: string) =>
  readFile(loginFilesIn(folder)[0] ?? "", "latin1").catch(() => "");
const unreadable: Array<[string, (folder: string) => void | Promise<void>]> = [
  ["of another version", (folder) => replaceLogin(folder, JSON.stringify({ token: OLD }))],
  ["that is no JSON", (folder) => replaceLogin(folder, `{"refresh":${OLD}"}`)],
  ["with a zero byte", (folder) => replaceLogin(folder, JSON.stringify({}) + "\0" + OLD)],
  ["that is no text", (folder) => replaceLogin(folder, Buffer.from(OLD))],
  ["that is no database", (folder) => writeFile(loginFilesIn(folder)[0] ?? "", OLD.repeat(500))],
];

describe.each(unreadable)("a login %s", (_, breaks) => {
  it("counts as signed out, and signing in again repairs it", async () => {
    const { folder, login, open, signIn } = await computer();
    await signIn();
    await breaks(folder);
    expect(await accountIn(folder)).toBeNull();
    expect(await tokenFor(folder, "a turn", "x")).toBeNull();
    const { at, stop, over } = await open();
    expect(await (await fetch(at)).text()).toContain("Continue with ChatGPT");
    stop.abort();
    await over;
    expect(await signIn()).toContain("You’re using your ChatGPT plan");
    expect(await tokenIn(folder, "a turn")).toBe((await login())?.tokens?.access);
    expect(await fileOf(folder)).not.toContain(OLD);
  });

  it("is gone after signing out", async () => {
    const { folder, signIn } = await computer();
    await signIn();
    await breaks(folder);
    expect(await signOut(folder)).toBe(true);
    expect(await fileOf(folder)).not.toContain(OLD);
    expect(await accountIn(folder)).toBeNull();
  });

  it("is gone once anything asks what to mask", async () => {
    const { folder, login, signIn } = await computer();
    await signIn();
    await breaks(folder);
    expect(signInsIn(folder).filter(Boolean)).toEqual(["key"]);
    expect(await fileOf(folder)).not.toContain(OLD);
    await signIn();
    expect(signInsIn(folder)).toContain((await login())?.tokens?.access);
  });
});

it("loses nothing when many find a broken file at the same time", async () => {
  const { folder } = await computer();
  await writeFile(loginFilesIn(folder)[0] ?? "", OLD.repeat(500));
  const names = Array.from({ length: 20 }, (_, index) => `person ${index}`);
  await Promise.all(
    names.map((name) =>
      changeLogin(folder, (now) => {
        const accounts = { ...now?.accounts, [name]: { consentedAt: null } };
        const empty = { hostId: "", auth: "", client: null, idToken: null };
        return Promise.resolve({
          next: { ...empty, accounts, isPlanOff: false, tokens: null },
          result: null,
        });
      }),
    ),
  );
  const saved = await changeLogin(folder, (now) => Promise.resolve({ next: null, result: now }));
  expect(Object.keys(saved?.accounts ?? {}).toSorted()).toEqual(names.toSorted());
  expect(
    await changeLogin(folder, (now) => Promise.resolve({ next: null, result: now })),
  ).toBeNull();
});

it("can be read at once after a save that had to wait for another process", async () => {
  const { folder, login, signIn } = await computer();
  await signIn();
  const { saved } = await savingLate(folder);
  expect(signInsIn(folder)).toContain((await login())?.tokens?.access);
  expect(await saved).not.toBeNull();
});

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
    expect(await fileOf(folder)).not.toContain("LEAK-refresh");
  });
});
