/** Where many people who do not know each other have an address. It says nothing about a company. */
const MAIL_PROVIDERS: ReadonlySet<string> = new Set([
  "126.com",
  "163.com",
  "aol.com",
  "arcor.de",
  "bluewin.ch",
  "duck.com",
  "fastmail.com",
  "free.fr",
  "freenet.de",
  "gmail.com",
  "gmx.at",
  "gmx.ch",
  "gmx.com",
  "gmx.de",
  "gmx.net",
  "googlemail.com",
  "hey.com",
  "hotmail.co.uk",
  "hotmail.com",
  "hotmail.de",
  "hotmail.fr",
  "icloud.com",
  "laposte.net",
  "libero.it",
  "live.com",
  "mac.com",
  "mail.com",
  "mail.ru",
  "mailbox.org",
  "me.com",
  "msn.com",
  "naver.com",
  "orange.fr",
  "outlook.com",
  "outlook.de",
  "outlook.fr",
  "pm.me",
  "posteo.de",
  "proton.me",
  "protonmail.com",
  "qq.com",
  "rocketmail.com",
  "t-online.de",
  "tutanota.com",
  "web.de",
  "wp.pl",
  "yahoo.co.uk",
  "yahoo.com",
  "yahoo.de",
  "yahoo.fr",
  "yandex.ru",
  "ymail.com",
  "zoho.com",
]);
/** Where companies have a page beside those of others. */
const SHARED_HOSTS = [
  "facebook.com",
  "github.com",
  "instagram.com",
  "linkedin.com",
  "linktr.ee",
  "sites.google.com",
  "tiktok.com",
  "x.com",
  "xing.com",
  "youtube.com",
];

const isShared = (host: string) =>
  MAIL_PROVIDERS.has(host) ||
  SHARED_HOSTS.some((shared) => host === shared || host.endsWith(`.${shared}`));
const ofItsOwn = (host: string) => (isShared(host) || !host.includes(".") ? null : host);

/** What a company is recognized by. Null when the address is one at a mail provider. */
export const domainOfEmail = (address: string): string | null =>
  ofItsOwn(address.slice(address.lastIndexOf("@") + 1).toLowerCase());

/** The host without `www.`. Null when the website is a page among those of others. */
export const domainOfWebsite = (website: string): string | null =>
  ofItsOwn(new URL(website).hostname.replace(/^www\./u, ""));

/** The first that says something about a company. */
export const domainOfEmails = (addresses: Array<string>): string | null =>
  addresses.map(domainOfEmail).find((domain) => domain !== null) ?? null;

/** What to call the company of an address until someone knows better: Blue Harbor for blue-harbor.example. */
export const nameOfDomain = (domain: string): string =>
  (domain.split(".")[0] ?? domain)
    .split("-")
    .filter((word) => word !== "")
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    .join(" ");
