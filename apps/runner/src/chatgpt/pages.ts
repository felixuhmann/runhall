// By another name, because the formatter would change the text of a page inside `markup`.
import { html as markup, raw } from "hono/html";

/** Where ChatGPT shows how much of the plan is used. */
export const USAGE = "https://chatgpt.com/settings/usage";

const MARK = raw(
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z"/></svg>',
);

type Html = ReturnType<typeof markup>;

const page = (title: string, body: Html) => markup`<!doctype html>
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

const usage = (words: string) =>
  markup`<a href="${USAGE}" target="_blank" rel="noreferrer">${words}</a>`;

const alert = (words: Html | string) => markup`<p role="alert"><strong>${words}</strong></p>`;

const date = new Intl.DateTimeFormat("en", { dateStyle: "long" });
/** Codex cannot do without it, because its work goes on after the person has left. */
const consentPart = (path: string, consentedAt: string) => markup`
<form method="post" action="${path}switch-off">
  <p>Runhall may also use your plan while you are away. You agreed to that on ${date.format(new Date(consentedAt))}. Codex cannot work here without it, so switching it off also signs you out.</p>
  <button class="quiet">Switch it off</button>
</form>`;

const consentBox = markup`
  <label><input type="checkbox" name="background" value="yes" required> <span>Runhall may also use my plan while I am away: after I allow something, when this computer is online again, and when an agent goes on with work in my thread.</span></label>`;

/** `consentedAt` is of the account that was here last. */
export const signInPage = ({
  path,
  origin,
  problem,
  consentedAt,
}: {
  path: string;
  origin: string;
  problem: string | null;
  consentedAt: string | null;
}) =>
  page(
    "Use Codex in Runhall with your ChatGPT plan",
    markup`${problem && alert(problem)}
<p>Agents in your Only me threads can then think with Codex on this computer. Only your own threads use your plan.</p>
<p><small>What you and the agent write, and what Codex reads and changes here, goes to OpenAI under your ChatGPT account, and is kept in the thread on ${origin}. Your sign-in stays on this computer. Runhall learns your name and email address from ChatGPT and keeps them only here.</small></p>
<form method="post" action="${path}start">${!consentedAt && consentBox}
  <button>${MARK} Continue with ChatGPT</button>
</form>${consentedAt && consentPart(path, consentedAt)}`,
  );

/** For an answer that nobody asked for. Whoever sees it may not be the person, so it leads nowhere. */
export const strayPage = page(
  "This sign-in is over",
  markup`<p>To begin again, open the address in your terminal.</p>`,
);

export const signedInPage = ({
  path,
  email,
  consentedAt,
}: {
  path: string;
  email: string | undefined;
  consentedAt: string | null;
}) =>
  page(
    "Using ChatGPT plan",
    markup`<p>Codex on this computer is signed in${email && ` as ${email}`}. ${usage("Manage usage")}</p>
<form method="post" action="${path}sign-out"><button class="quiet">Sign out</button></form>${consentedAt && consentPart(path, consentedAt)}`,
  );

/** OpenAI wants this once for each account, and not at a later sign-in. */
export const welcomePage = page(
  "You’re using your ChatGPT plan",
  markup`<p>Eligible usage in this app uses your ChatGPT plan. Manage usage in your ${usage("ChatGPT settings")}.</p>
<p>You can close this window.</p>`,
);
export const againPage = page(
  "You’re signed in again",
  markup`<p>Codex on this computer uses your ChatGPT plan. ${usage("Manage usage")}</p>
<p>You can close this window.</p>`,
);

/** ChatGPT still trusts Runhall when it did not hear of it. */
const unheard = (isConfirmed: boolean) =>
  !isConfirmed &&
  alert(
    markup`ChatGPT did not confirm it, so also disconnect Runhall in your ${usage("ChatGPT settings")}.`,
  );
export const goodbyePage = (isConfirmed: boolean) =>
  page(
    isConfirmed ? "You’re signed out" : "You’re signed out here",
    markup`${unheard(isConfirmed)}<p>You can close this window.</p>`,
  );
export const switchedOffPage = (isConfirmed: boolean) =>
  page(
    "Work while you are away is switched off",
    markup`${unheard(isConfirmed)}<p>You are signed out too. When you sign in again, Runhall asks you again. You can close this window.</p>`,
  );
