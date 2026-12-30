import { createHash, createPublicKey, randomBytes, randomUUID, verify } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { text } from "node:stream/consumers";
import { z } from "zod";
import {
  changeLogin,
  granted,
  hasPlan,
  PLAN_SCOPE,
  post,
  RESOURCE,
  signOut,
  tokensOf,
} from "./login.ts";
import type { ChatGptLogin } from "./login.ts";
import { DEVICES, isDeviceFolder, readDevice } from "../device/folder.ts";
import { openInBrowser } from "../system/host.ts";
import type { Host } from "../system/host.ts";

/** The one that OpenAI recommends. Any other works too when something else has it. */
const PORT = 1455;
const CALLBACK = "/auth/callback";
const USAGE = "https://chatgpt.com/settings/usage";
/** The ID of an app that OpenAI does not know yet. */
const NEW_CLIENT = "dynamic_agent_client";

/** The runner reports again when this file changes. */
export const SIGNED = "signed";

const claims = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  sub: z.string(),
  exp: z.number(),
  nonce: z.string().nullish(),
  email: z.string().optional(),
});
const jwtHead = z.object({ alg: z.literal("RS256"), kid: z.string() });
const jwks = z.object({ keys: z.array(z.looseObject({ kid: z.string() })) });
const partOf = (token: string, index: number) =>
  z.json().parse(JSON.parse(Buffer.from(token.split(".")[index] ?? "", "base64url").toString()));
const fresh = () => randomBytes(32).toString("base64url");

/** Reads an ID token that OpenAI signed for this client and this sign-in. */
async function readIdToken(token: string, { auth, clientId, nonce }: Record<string, string>) {
  const { kid } = jwtHead.parse(partOf(token, 0));
  const { keys } = jwks.parse(
    await (await fetch(auth + "/.well-known/jwks.json", { redirect: "error" })).json(),
  );
  const key = keys.find((it) => it.kid === kid);
  const [head, body, signature = ""] = token.split(".");
  const isSigned =
    key &&
    verify(
      "RSA-SHA256",
      Buffer.from(`${head}.${body}`),
      createPublicKey({ key, format: "jwk" }),
      Buffer.from(signature, "base64url"),
    );
  const said = claims.parse(partOf(token, 1));
  if (
    !isSigned ||
    said.iss !== auth ||
    ![said.aud].flat().includes(clientId ?? "") ||
    said.exp * 1000 < Date.now() ||
    said.nonce !== nonce
  ) {
    throw new Error("The answer of ChatGPT was not for this sign-in.");
  }
  return said;
}

const escaped = (words: string) =>
  words.replaceAll(/[&<>"]/gu, (it) => `&#${it.codePointAt(0) ?? 0};`);

const MARK =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z"/></svg>';

const page = (title: string, body: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title}</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; color: #111; background: #fff; max-width: 30rem; margin: 12vh auto; padding: 0 1.25rem; }
  h1 { font-size: 1.4rem; line-height: 1.3; }
  label { display: flex; gap: .6rem; align-items: start; margin: 1.5rem 0; }
  input { margin-top: .35rem; }
  button { font: inherit; font-weight: 500; display: inline-flex; gap: .5rem; align-items: center; min-height: 44px; padding: 0 1.25rem; border: 0; border-radius: 999px; color: #fff; background: #000; cursor: pointer; }
  button.quiet { color: #111; background: #eee; }
  :focus-visible { outline: 3px solid #4d8dff; outline-offset: 2px; }
  a { color: inherit; }
  small { color: #555; }
  @media (prefers-color-scheme: dark) {
    body { color: #eee; background: #171717; }
    button { color: #000; background: #fff; }
    button.quiet { color: #eee; background: #333; }
    small { color: #aaa; }
  }
</style>
<h1>${title}</h1>
${body}`;

const date = new Intl.DateTimeFormat("en", { dateStyle: "long" });
/** Codex cannot do without it, because its work goes on after the person has left. */
const consentPart = (consentedAt: string) => `
<form method="post" action="/PATH/switch-off">
  <p>Runhall may also use your plan while you are away. You agreed to that on ${date.format(new Date(consentedAt))}. Codex cannot work here without it, so switching it off also signs you out.</p>
  <button class="quiet">Switch it off</button>
</form>`;

/** `consentedAt` is of the account that was here last. */
const signInPage = (origin: string, problem: string, consentedAt: string | null) =>
  page(
    "Use Codex in Runhall with your ChatGPT plan",
    `${problem && `<p role="alert"><strong>${escaped(problem)}</strong></p>`}
<p>Agents in your Only me threads can then think with Codex on this computer. Only your own threads use your plan.</p>
<p><small>What you and the agent write, and what Codex reads and changes here, goes to OpenAI under your ChatGPT account, and is kept in the thread on ${escaped(origin)}. Your sign-in stays on this computer. Runhall learns your name and email address from ChatGPT and keeps them only here.</small></p>
<form method="post" action="/PATH/start">${
      consentedAt
        ? ""
        : `
  <label><input type="checkbox" name="background" value="yes" required> <span>Runhall may also use my plan while I am away: after I allow something, when this computer is online again, and when an agent goes on with work in my thread.</span></label>`
    }
  <button>${MARK} Continue with ChatGPT</button>
</form>${consentedAt ? consentPart(consentedAt) : ""}`,
  );

/** For an answer that nobody asked for. Whoever sees it may not be the person, so it leads nowhere. */
const strayPage = page(
  "This sign-in is over",
  "<p>To begin again, open the address in your terminal.</p>",
);

const signedInPage = (email: string | undefined, consentedAt: string | null) =>
  page(
    "Using ChatGPT plan",
    `<p>Codex on this computer is signed in${email ? ` as ${escaped(email)}` : ""}. <a href="${USAGE}" target="_blank" rel="noreferrer">Manage usage</a></p>
<form method="post" action="/PATH/sign-out"><button class="quiet">Sign out</button></form>${consentedAt ? consentPart(consentedAt) : ""}`,
  );

/** OpenAI wants this once for each account, and not at a later sign-in. */
const welcomePage = page(
  "You’re using your ChatGPT plan",
  `<p>Eligible usage in this app uses your ChatGPT plan. Manage usage in your <a href="${USAGE}" target="_blank" rel="noreferrer">ChatGPT settings</a>.</p>
<p>You can close this window.</p>`,
);
const againPage = page(
  "You’re signed in again",
  `<p>Codex on this computer uses your ChatGPT plan. <a href="${USAGE}" target="_blank" rel="noreferrer">Manage usage</a></p>
<p>You can close this window.</p>`,
);
/** ChatGPT still trusts Runhall when it did not hear of it. */
const unheard = (isConfirmed: boolean) =>
  isConfirmed
    ? ""
    : `<p role="alert"><strong>ChatGPT did not confirm it, so also disconnect Runhall in your <a href="${USAGE}" target="_blank" rel="noreferrer">ChatGPT settings</a>.</strong></p>`;
const goodbyePage = (isConfirmed: boolean) =>
  page(
    isConfirmed ? "You’re signed out" : "You’re signed out here",
    unheard(isConfirmed) + "<p>You can close this window.</p>",
  );
const switchedOffPage = (isConfirmed: boolean) =>
  page(
    "Work while you are away is switched off",
    unheard(isConfirmed) +
      "<p>You are signed out too. When you sign in again, Runhall asks you again. You can close this window.</p>",
  );
/** The same for the terminal. */
const goodbye = (isConfirmed: boolean) =>
  isConfirmed
    ? "Signed out."
    : "Signed out here. ChatGPT did not confirm it, so also disconnect Runhall in your ChatGPT settings.";

const emailIn = (login: ChatGptLogin | null) =>
  login?.idToken ? claims.parse(partOf(login.idToken, 1)).email : undefined;
/** When the account that was here last agreed to work in the background. */
const consentIn = (login: ChatGptLogin | null) =>
  (login?.client && login.accounts[login.client.subject]?.consentedAt) ?? null;

/** The sign-in under way. */
interface Begun {
  state: string;
  nonce: string;
  verifier: string;
  login: ChatGptLogin;
  consentedAt: string;
}

/**
 * Lets the person at this computer sign in to ChatGPT for one device, or sign out. It opens a page
 * of its own, because OpenAI wants its button and the consent on one, and returns once that is done.
 */
export async function signInTo(
  host: Host,
  id: string,
  { say, signal }: { say: (line: string) => void; signal: AbortSignal },
): Promise<void> {
  const folder = resolve(host.data, DEVICES, id);
  const device = isDeviceFolder(folder) ? readDevice(folder) : null;
  if (!device) {
    throw new Error("This computer does not have that device. Use the command from Your devices.");
  }
  const { origin } = device;
  const { auth } = host.chatGpt;
  /** Only the page that this opened knows it. */
  const secret = randomBytes(16).toString("hex");
  const look = () => changeLogin(folder, (now) => Promise.resolve({ next: now, result: now }));
  const over = Promise.withResolvers<string>();
  let port = 0;
  let begun: Begun | null = null;

  const redirectUri = () => `http://127.0.0.1:${port}${CALLBACK}`;

  /** The address where the person signs in. */
  async function start(hasAgreed: boolean) {
    const now = await look();
    const consentedAt = hasAgreed ? new Date().toISOString() : consentIn(now);
    if (!consentedAt) {
      throw new Error("Runhall needs the box, because its work goes on while you are away.");
    }
    const login: ChatGptLogin = {
      hostId: now?.hostId ?? "urn:uuid:" + randomUUID(),
      auth,
      client: now?.client ?? null,
      idToken: now?.idToken ?? null,
      accounts: now?.accounts ?? {},
      isPlanOff: now?.isPlanOff ?? false,
      tokens: null,
    };
    // OpenAI has to see the same one after a sign-in that broke off.
    await changeLogin(folder, (last) => Promise.resolve({ next: last ?? login, result: null }));
    begun = { state: fresh(), nonce: fresh(), verifier: fresh(), login, consentedAt };
    const { client, hostId, idToken } = login;
    const to = new URL(auth + "/api/accounts/authorize");
    to.search = new URLSearchParams({
      client_id: client?.id ?? NEW_CLIENT,
      ...(!client && { agent_name_hint: "Runhall" }),
      // Otherwise it would sign in without the plan again, and not ask.
      ...(client && login.isPlanOff && { prompt: "consent" }),
      ...(idToken && { id_token_hint: idToken }),
      ext_agent_host_id: hostId,
      response_type: "code",
      redirect_uri: redirectUri(),
      scope: `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`,
      resource: RESOURCE,
      state: begun.state,
      nonce: begun.nonce,
      code_challenge: createHash("sha256").update(begun.verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    return to.href;
  }

  /** Takes what ChatGPT sent back for `sent`. Returns whether this account is new here. */
  async function finish(sent: Begun, given: URLSearchParams) {
    const code = given.get("code");
    if (!code) {
      throw new Error(
        given.get("error") === "access_denied"
          ? "You did not allow it, so nothing changed."
          : "ChatGPT did not sign you in. Try again.",
      );
    }
    const { client: known, accounts } = sent.login;
    const clientId = given.get("client_id") ?? known?.id;
    if (!clientId || (known && clientId !== known.id)) {
      throw new Error("The answer of ChatGPT was not for this sign-in.");
    }
    const answer = await post(auth + "/api/accounts/oauth/token", {
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: sent.verifier,
      redirect_uri: redirectUri(),
      resource: RESOURCE,
    });
    if (!answer.ok) {
      throw new Error("ChatGPT did not sign you in. Try again.");
    }
    const tokens = granted.parse(await answer.json());
    const idToken = z.string().parse(tokens.id_token);
    const { sub: subject } = await readIdToken(idToken, { auth, clientId, nonce: sent.nonce });
    if (known && known.subject !== subject) {
      await changeLogin(folder, () =>
        Promise.resolve({ next: { ...sent.login, client: null, idToken: null }, result: null }),
      );
      throw new Error(
        "That is another ChatGPT account than before. To change to it, continue again.",
      );
    }
    const mayUsePlan = hasPlan(tokens.scope ?? "");
    const { consentedAt } = sent;
    await changeLogin(folder, () =>
      Promise.resolve({
        next: {
          ...sent.login,
          client: { id: clientId, subject },
          idToken,
          accounts: mayUsePlan ? { ...accounts, [subject]: { consentedAt } } : accounts,
          isPlanOff: !mayUsePlan,
          tokens: mayUsePlan ? tokensOf(tokens) : null,
        },
        result: null,
      }),
    );
    if (!mayUsePlan) {
      throw new Error(
        "You signed in, but did not allow Runhall to use your ChatGPT plan. Codex needs that.",
      );
    }
    await writeFile(resolve(folder, SIGNED), "");
    return !accounts[subject];
  }

  /** Takes back the consent of the account that was here last, and signs it out. */
  async function switchOff() {
    await changeLogin(folder, (now) => {
      const { client, accounts } = now ?? {};
      const next = now &&
        client && {
          ...now,
          accounts: { ...accounts, [client.subject]: { consentedAt: null } },
        };
      return Promise.resolve({ next: next ?? now, result: null });
    });
    return leave();
  }

  /** Signs out. Returns whether ChatGPT confirmed it. */
  async function leave() {
    const isConfirmed = await signOut(folder);
    await writeFile(resolve(folder, SIGNED), "");
    return isConfirmed;
  }

  const server = createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url ?? "", "http://127.0.0.1");
    const show = (body: string, status = 200) =>
      new Promise<void>((done) => {
        res
          .writeHead(status, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "referrer-policy": "no-referrer",
            "x-frame-options": "DENY",
          })
          .end(body.replaceAll("/PATH/", `/${secret}/`), done);
      });
    void handle(`${req.method} ${pathname}`, searchParams, { req, res, show }).catch(
      async (error: unknown) => {
        const words = error instanceof Error ? error.message : "Something failed. Try again.";
        const now = await look().catch(() => null);
        await show(signInPage(origin, words, consentIn(now)), 400);
      },
    );
  });

  async function handle(
    asked: string,
    given: URLSearchParams,
    {
      req,
      res,
      show,
    }: {
      req: AsyncIterable<Uint8Array>;
      res: ServerResponse;
      show: (body: string, status?: number) => Promise<void>;
    },
  ) {
    switch (asked) {
      case `GET /${secret}/`: {
        const now = await look();
        const consentedAt = consentIn(now);
        await show(
          now?.tokens
            ? signedInPage(emailIn(now), consentedAt)
            : signInPage(origin, "", consentedAt),
        );
        break;
      }
      case `POST /${secret}/start`: {
        const form = new URLSearchParams(await text(req));
        const location = await start(form.get("background") === "yes");
        res.writeHead(303, { location, "referrer-policy": "no-referrer" }).end();
        break;
      }
      case `GET ${CALLBACK}`: {
        const sent = begun;
        if (!sent || given.get("state") !== sent.state) {
          await show(strayPage, 400);
          break;
        }
        begun = null;
        const isNew = await finish(sent, given);
        await show(isNew ? welcomePage : againPage);
        over.resolve("You're using your ChatGPT plan. Manage usage: " + USAGE);
        break;
      }
      case `POST /${secret}/sign-out`: {
        const isConfirmed = await leave();
        await show(goodbyePage(isConfirmed));
        over.resolve(goodbye(isConfirmed));
        break;
      }
      case `POST /${secret}/switch-off`: {
        const isConfirmed = await switchOff();
        await show(switchedOffPage(isConfirmed));
        over.resolve("Work while you are away is switched off. " + goodbye(isConfirmed));
        break;
      }
      default:
        res.writeHead(404).end();
    }
  }

  const listen = (at: number) =>
    new Promise<void>((done, fail) => {
      server.once("error", fail);
      server.listen(at, "127.0.0.1", () => {
        server.off("error", fail);
        done();
      });
    });
  await listen(PORT).catch(() => listen(0));
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- It listens on a port.
  port = (server.address() as AddressInfo).port;
  const link = `http://127.0.0.1:${port}/${secret}/`;
  say(`\n  Open   ${link}\n`);
  openInBrowser(host, link);
  if (!host.hasDesktop) {
    say(
      `On another computer, run this first, with the name of this one, and keep it open:\n  ssh -L ${port}:127.0.0.1:${port} <this computer>\n`,
    );
  }
  signal.addEventListener("abort", () => over.resolve("Nothing changed."), { once: true });
  try {
    say(await over.promise);
  } finally {
    server.closeIdleConnections();
    server.close();
  }
}
