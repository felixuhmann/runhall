import { useSearchParams } from "react-router";

const base = "http://app.invalid";

/** The path to continue to after signing in, or "/" when `next` would leave this app. */
export function safeNext(next: string | null): string {
  if (!next?.startsWith("/") || next.includes("\\") || !URL.canParse(next, base)) {
    return "/";
  }
  const url = new URL(next, base);
  if (url.origin !== base || url.pathname.startsWith("//")) {
    return "/";
  }
  return url.pathname + url.search + url.hash;
}

/** What `accountPath` put in the address of the screen that is open. */
export function useAccountSearch() {
  const [search] = useSearchParams();
  return { next: safeNext(search.get("next")), email: search.get("email") };
}

type AccountPage = "/sign-in" | "/sign-up" | "/forgot-password";

/** Links to an account page. `email` fills the address in and fixes it. */
export function accountPath(page: AccountPage, next: string, email?: string | null): string {
  const search = new URLSearchParams();
  if (next !== "/") {
    search.set("next", next);
  }
  if (email) {
    search.set("email", email);
  }
  return search.size > 0 ? `${page}?${search.toString()}` : page;
}
