import { expect } from "@playwright/test";
import { linkFor } from "./mail.ts";
import {
  allowError,
  confirm,
  createWorkspace,
  heading,
  loseAnswer,
  newPerson,
  register,
  signIn,
  signUp,
  test,
} from "./person.ts";

test("the first person runs the installation and decides who can sign up", async ({ browser }) => {
  const leo = await newPerson(browser, "Leo Park");
  await register(leo);
  const mira = await newPerson(browser, "Mira Klein");
  await mira.page.goto("/sign-up");
  await expect(mira.page.getByText(/you become its admin/u)).toBeVisible();
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Forma Studio");

  // Leo signed up in time but confirms too late, and learns what to do instead.
  allowError(leo.page, /403 \(Forbidden\) at \/api\/auth\/(verify-email|sign-in\/email)$/u);
  await leo.page.goto(await linkFor(leo.email));
  await expect(heading(leo.page, "You need an invitation")).toBeVisible();
  await leo.page.getByRole("link", { name: "Sign in" }).click();
  await signIn(leo);
  await expect(heading(leo.page, "You need an invitation")).toBeVisible();
  await leo.page.getByRole("link", { name: "Sign in" }).click();
  await expect(heading(leo.page, "Sign in")).toBeVisible();

  const sam = await newPerson(browser, "Sam Stone");
  await sam.page.goto("/sign-in");
  await expect(sam.page.getByText(/Open the link in your invitation/u)).toBeVisible();
  await expect(sam.page.getByRole("link", { name: "Create an account" })).toHaveCount(0);
  await sam.page.goto("/sign-up");
  await expect(heading(sam.page, "You need an invitation")).toBeVisible();

  // The screen shows what the server has, even when its answer gets lost.
  await mira.page.goto(workspace + "/settings");
  await mira.page.getByRole("link", { name: "Installation" }).click();
  await expect(mira.page.getByText(/^Only people invited to a workspace/u)).toBeVisible();
  await loseAnswer(mira.page, "**/api/installation");
  await mira.page.getByRole("switch", { name: "Open sign-ups" }).click();
  await confirm(mira.page, "Open sign-ups");
  await expect(mira.page.getByText(/address can create an account\.$/u)).toBeVisible();

  await signUp(sam);
  await sam.page.goto((await createWorkspace(sam.page, "Stone")) + "/settings");
  await expect(heading(sam.page, "General")).toBeVisible();
  await expect(sam.page.getByRole("link", { name: "Installation" })).toHaveCount(0);
  await sam.page.goto(sam.page.url() + "/installation");
  await expect(heading(sam.page, "This item is unavailable")).toBeVisible();
});
