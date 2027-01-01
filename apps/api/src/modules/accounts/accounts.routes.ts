import { api } from "@company/shared";
import { Hono } from "hono";
import { emailLimits } from "../../app/email-limits.ts";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler, defineOpenHandler } from "../../app/handler.ts";
import { sendPasswordReset } from "../workspaces/people.service.ts";
import { me } from "../workspaces/workspaces.service.ts";
import { editInstallation, signUpsOn } from "./installation.service.ts";
import { acceptInvitation, previewInvitation, signUpInvited } from "./joining.service.ts";

const { accounts } = api;

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.get(
  accounts.me.path,
  defineHandler(accounts.me)(({ var: { runtime, actor } }) => me(runtime, actor)),
);
accountRoutes.put(
  accounts.setTimeZone.path,
  defineHandler(accounts.setTimeZone)(async ({ var: { runtime, actor } }, { json }) => {
    await runtime.database.accounts.setTimeZone(actor.id, json.timeZone);
    return null;
  }),
);
accountRoutes.get(
  accounts.signUpPolicy.path,
  defineOpenHandler(accounts.signUpPolicy)(async ({ var: { runtime } }) => ({
    signUps: await signUpsOn(runtime.database),
  })),
);
accountRoutes.patch(
  accounts.editInstallation.path,
  defineHandler(accounts.editInstallation)(({ var: { runtime, actor } }, { json }) =>
    editInstallation(runtime.database, actor.id, json),
  ),
);
accountRoutes.post(
  accounts.sendPasswordReset.path,
  defineHandler(
    accounts.sendPasswordReset,
    ...emailLimits(accounts.sendPasswordReset, ({ param }) => param.userId),
  )(({ var: { runtime, actor } }, { param }) => sendPasswordReset(runtime, actor, param)),
);
accountRoutes.post(
  accounts.previewInvitation.path,
  defineOpenHandler(accounts.previewInvitation)(({ var: { runtime } }, { json }) =>
    previewInvitation(runtime, json),
  ),
);
accountRoutes.post(
  accounts.signUpInvited.path,
  defineOpenHandler(accounts.signUpInvited)(({ var: { runtime } }, { json }) =>
    signUpInvited(runtime, json),
  ),
);
accountRoutes.post(
  accounts.acceptInvitation.path,
  defineHandler(accounts.acceptInvitation)(({ var: { runtime, actor } }, { json }) =>
    acceptInvitation(runtime, actor, json),
  ),
);
