import { expect, test } from "vite-plus/test";
import { hidePasswords, rememberPassword, secretWords } from "./passwords.ts";

test("a password is hidden in every form it takes, and only as it was last typed", () => {
  for (const password of ["hunt", 'hunter 2&"ü']) {
    rememberPassword({ field: "a", password, isWhole: false });
  }
  rememberPassword({ field: "b", password: "abc", isWhole: true });
  rememberPassword({ field: "c", password: 'hunter 2&"ü and more', isWhole: true });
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
  "Code",
  "PIN *",
  "Sign-in code",
  "VerificationCode",
  "accountPIN",
  "PIN-Code",
  "OTP",
  "TAN",
  "mTAN",
  "Geheimzahl",
  "Einmalcode",
  "Kartenprüfnummer",
  "Kartennummer",
  "Bestätigungscode",
  "Sicherheitscode",
  "Freigabecode",
  "Prüfziffer",
  "API key",
  "Access token",
  "Card number",
  "Enter the 6 digits from your app",
  "6-stelliger Code",
  "Contraseña",
  "Código de verificación",
  "Clave de acceso",
  "Codice di verifica",
  "Mot de passe",
  "Code de sécurité",
  "Wachtwoord",
  "Verificatiecode",
  "Senha",
  "Código de segurança",
  "Hasło",
  "Kod weryfikacyjny",
])("%s names a secret", (name) => {
  expect(secretWords.test(name)).toBe(true);
});

test.for([
  "Postal code",
  "Postcode",
  "Postleitzahl",
  "ZIP Code",
  "zipCode",
  "postal_code",
  "Promo code",
  "Discount code",
  "Promocode",
  "Gutscheincode",
  "Barcode",
  "Country code",
  "Order code",
  "Código postal",
  "Codice fiscale",
  "Pin board",
  "Token of thanks",
  "Palabra clave",
  "Secretary",
  "Company",
  "Standard",
])("%s names nothing secret", (name) => {
  expect(secretWords.test(name)).toBe(false);
});
