import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createAdaptorServer } from "@hono/node-server";
import type { HttpBindings } from "@hono/node-server";
import { Hono } from "hono";
import type { Context } from "hono";
import { consentIn, emailIn, openSignIn } from "./oauth.ts";
import {
  againPage,
  goodbyePage,
  signedInPage,
  signInPage,
  strayPage,
  switchedOffPage,
  welcomePage,
} from "./pages.ts";

/** The one that OpenAI recommends. Any other works too when something else has it. */
const PORT = 1455;
const CALLBACK = "/auth/callback";

/** What the person did on the page. ChatGPT can leave a sign-out unconfirmed. */
export type SignInEnd =
  | { did: "signed_in" }
  | { did: "signed_out" | "switched_off"; isConfirmed: boolean };

interface Env {
  Bindings: HttpBindings;
}

const show = (c: Context<Env>, page: { toString: () => string }, status: 200 | 400 = 200) =>
  c.body(page.toString(), status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
  });

/** The five routes. `onEnd` comes once the last page is with the browser. */
function routes(
  signIn: ReturnType<typeof openSignIn>,
  { path, origin, onEnd }: { path: string; origin: string; onEnd: (end: SignInEnd) => void },
) {
  const app = new Hono<Env>();
  const last = (c: Context<Env>, page: { toString: () => string }, end: SignInEnd) => {
    c.env.outgoing.once("close", () => {
      onEnd(end);
    });
    return show(c, page);
  };

  // Hono answers HEAD as it answers GET, and that could finish a sign-in.
  app.use((c, next) => (c.req.method === "HEAD" ? Promise.resolve(c.body(null, 404)) : next()));
  app.get(path, async (c) => {
    const now = await signIn.look();
    const consentedAt = consentIn(now);
    return show(
      c,
      now?.tokens
        ? signedInPage({ path, email: emailIn(now), consentedAt })
        : signInPage({ path, origin, problem: null, consentedAt }),
    );
  });
  app.post(path + "start", async (c) => {
    const { background } = await c.req.parseBody();
    const to = await signIn.start(background === "yes");
    c.header("referrer-policy", "no-referrer");
    return c.redirect(to, 303);
  });
  app.get(CALLBACK, async (c) => {
    const given = new URL(c.req.url).searchParams;
    const sent = signIn.take(given.get("state"));
    if (!sent) {
      return show(c, strayPage, 400);
    }
    const isNew = await signIn.finish(sent, given);
    return last(c, isNew ? welcomePage : againPage, { did: "signed_in" });
  });
  app.post(path + "sign-out", async (c) => {
    const isConfirmed = await signIn.leave();
    return last(c, goodbyePage(isConfirmed), { did: "signed_out", isConfirmed });
  });
  app.post(path + "switch-off", async (c) => {
    const isConfirmed = await signIn.switchOff();
    return last(c, switchedOffPage(isConfirmed), { did: "switched_off", isConfirmed });
  });
  app.notFound((c) => c.body(null, 404));
  app.onError(async ({ message: problem }, c) => {
    const now = await signIn.look().catch(() => null);
    return show(c, signInPage({ path, origin, problem, consentedAt: consentIn(now) }), 400);
  });
  return app;
}

/** Opens the page where a person signs a device in to ChatGPT, or out. */
export async function openSignInPage(
  folder: string,
  { auth, origin, onEnd }: { auth: string; origin: string; onEnd: (end: SignInEnd) => void },
) {
  /** Only the page that this opened knows it. */
  const path = `/${randomBytes(16).toString("hex")}/`;
  let port = 0;
  const signIn = openSignIn(folder, auth, () => `http://127.0.0.1:${port}${CALLBACK}`);
  const { fetch } = routes(signIn, { path, origin, onEnd });
  const server = createAdaptorServer({ fetch, overrideGlobalObjects: false });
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
  return {
    port,
    link: `http://127.0.0.1:${port}${path}`,
    close: () => {
      if ("closeIdleConnections" in server) {
        server.closeIdleConnections();
      }
      server.close();
    },
  };
}
