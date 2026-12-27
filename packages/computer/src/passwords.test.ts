import { expect, test } from "vite-plus/test";
import { hidePasswords, rememberPassword, secretWords } from "./passwords.ts";

test("a password is hidden in every form it takes, and only as it was last typed", () => {
  for (const password of ["hunt", 'hunter 2&"ü']) {
    rememberPassword({ field: "a", password });
  }
  rememberPassword({ field: "b", password: "abc" });
  rememberPassword({ field: "c", password: 'hunter 2&"ü and more' });
  rememberPassword({ kind: "click" });
  expect(hidePasswords('Hello hunter 2&"ü, abc hunts')).toBe("Hello (hidden), abc hunts");
  expect(hidePasswords('hunter 2&"ü and more')).toBe("(hidden)");
  expect(hidePasswords("/in?q=1&word=hunter+2%26%22%C3%BC&page=2")).toBe(
    "/in?q=1&word=(hidden)&page=2",
  );
  expect(hidePasswords("/in/hunter%202%26%22%C3%BC")).toBe("/in/(hidden)");
  expect(hidePasswords(String.raw`"hunter 2&\"ü"`)).toBe('"(hidden)"');
});

test.for([
  ["Code", true],
  ["Sign-in code", true],
  ["VerificationCode", true],
  ["accountPIN", true],
  ["OTP", true],
  ["TAN", true],
  ["mTAN", true],
  ["Geheimzahl", true],
  ["Einmalcode", true],
  ["Kartenprüfnummer", true],
  ["Kartennummer", true],
  ["Bestätigungscode", true],
  ["Sicherheitscode", true],
  ["Freigabecode", true],
  ["Prüfziffer", true],
  ["API key", true],
  ["Card number", true],
  ["Postal code", false],
  ["Postleitzahl", false],
  ["ZIP Code", false],
  ["zipCode", false],
  ["postal_code", false],
  ["Promo code", false],
  ["Discount code", false],
  ["Promocode", false],
  ["Company", false],
  ["Standard", false],
] as const)("sensitive label %s", ([name, secret]) => {
  expect(secretWords.test(name)).toBe(secret);
});
