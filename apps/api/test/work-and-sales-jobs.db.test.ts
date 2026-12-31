import { randomUUID } from "node:crypto";
import { api, dayAfter, endpoints, todayIn } from "@company/shared";
import type { CreateDealInput, CreateProjectInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addComment, addIssue, untilRead } from "./harness.ts";
import { office, TASKS_ADDRESS } from "./office.ts";

const inProject = (projectId: string) => ({ assignment: { projectId, milestoneId: null } });

/** Costs money, unless the model is on this computer. Read the answers and what each job changed. */
it.runIf(TASKS_ADDRESS)(
  "does ten jobs across customers and work with a real model",
  { timeout: 900_000 },
  async () => {
    const { owner, ana, ben, workspaceId, ask } = await office();
    const address = { workspaceId };
    const today = todayIn("Europe/Vienna", new Date());
    const inDays = (days: number) => dayAfter(today, days);
    const { stages } = await owner.ask(endpoints.deals, address, null);

    const addCustomer = async (
      name: string,
      contact: string,
      relationship: "customer" | "prospect",
    ) => {
      const [companyId, contactId] = [randomUUID(), randomUUID()];
      await owner.ask(endpoints.createCompany, address, {
        id: companyId,
        name,
        website: null,
        about: null,
        relationship,
        ownerId: null,
        labelIds: [],
      });
      await owner.ask(endpoints.createContact, address, {
        id: contactId,
        name: contact,
        role: null,
        company: { kind: "known", id: companyId },
        emails: [],
        phone: null,
        link: null,
        ownerId: null,
        doNotContact: false,
      });
      /** An answer links it or writes its name. */
      return { companyId, contactId, said: new RegExp(`${name}|${companyId}`, "u") };
    };
    type Customer = Awaited<ReturnType<typeof addCustomer>>;
    const addProject = (
      { companyId }: Customer,
      input: Pick<CreateProjectInput, "name" | "leadId" | "targetOn">,
    ) =>
      owner.ask(endpoints.createProject, address, {
        id: randomUUID(),
        summary: null,
        status: "in_progress",
        startOn: null,
        companyId,
        ...input,
      });
    const addDeal = (
      { companyId, contactId }: Customer,
      input: Pick<CreateDealInput, "name"> & Partial<CreateDealInput>,
    ) =>
      owner.ask(endpoints.createDeal, address, {
        id: randomUUID(),
        description: "",
        companyId,
        contactIds: [contactId],
        stageId: stages[0]!.id,
        ownerId: owner.id,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        labelIds: [],
        ...input,
      });
    const win = async (
      customer: Customer,
      name: string,
      {
        once = null,
        monthly = null,
        ...rest
      }: {
        on: string;
        once?: number | null;
        monthly?: number | null;
        startsOn: string | null;
        endsOn: string | null;
        projectId: string | null;
      },
    ) => {
      const { on, startsOn, endsOn, projectId } = rest;
      const deal = await addDeal(customer, { name, once, monthly });
      await owner.ask(
        endpoints.closeDeal,
        { workspaceId, dealId: deal.id },
        {
          to: "won",
          id: randomUUID(),
          on,
          once,
          monthly,
          startsOn,
          endsOn,
          project: projectId
            ? { kind: "known", id: projectId, withLinks: false }
            : { kind: "none" },
          followUps: [],
          customerFrom: null,
          saw: { once, monthly, startsOn: null, endsOn: null, projectId: null },
        },
      );
      return deal;
    };
    /** A contract of a year with so many days left. */
    const yearly = (daysLeft: number) => ({
      on: inDays(daysLeft - 365),
      startsOn: inDays(daysLeft - 365),
      endsOn: inDays(daysLeft),
    });

    const northstar = await addCustomer("Northstar", "Ren Ito", "customer");
    const brightwater = await addCustomer("Brightwater", "Lea Brandt", "customer");
    const halden = await addCustomer("Halden Studio", "Kai Moreno", "customer");
    const meridian = await addCustomer("Meridian", "Sol Vega", "customer");
    const cobalt = await addCustomer("Cobalt", "Ada Noor", "prospect");

    const portal = await addProject(northstar, {
      name: "Customer portal",
      leadId: ana.id,
      targetOn: inDays(-10),
    });
    const website = await addProject(brightwater, {
      name: "New website",
      leadId: ben.id,
      targetOn: inDays(-25),
    });
    const archive = await addProject(halden, {
      name: "Photo archive",
      leadId: ana.id,
      targetOn: inDays(45),
    });
    await win(northstar, "Hosting", { ...yearly(40), monthly: 180_000, projectId: portal.id });
    await win(brightwater, "Care plan", { ...yearly(300), monthly: 90_000, projectId: website.id });
    await win(halden, "Support", { ...yearly(30), monthly: 45_000, projectId: archive.id });
    const training = await win(meridian, "Training", {
      on: inDays(-6),
      once: 600_000,
      startsOn: null,
      endsOn: null,
      projectId: null,
    });
    const app = await addDeal(northstar, { name: "Mobile app", once: 3_200_000 });
    const relaunch = await addDeal(cobalt, { name: "Website relaunch", once: 1_850_000 });

    await addIssue(owner, workspaceId, {
      title: "Connect the invoices",
      body: "",
      dueOn: inDays(-3),
      ...inProject(portal.id),
    });
    await addIssue(owner, workspaceId, {
      title: "Design the login",
      body: "",
      status: "done",
      ...inProject(portal.id),
    });
    const texts = await addIssue(owner, workspaceId, {
      title: "Put the texts on the pages",
      body: "",
      ...inProject(website.id),
    });
    await addComment(
      ben,
      { workspaceId, number: texts.number },
      "We cannot go on. Lea sends the texts only after her board has approved the new prices.",
    );
    await addIssue(owner, workspaceId, {
      title: "Send Ren the offer for the app",
      body: "",
      assigneeId: owner.id,
      dueOn: inDays(2),
      dealId: app.id,
    });
    await owner.ask(api.salesActivity.log, address, {
      kind: "call",
      id: randomUUID(),
      about: { kind: "company", id: halden.companyId },
      day: inDays(-4),
      contactIds: [halden.contactId],
      body: "Kai likes the archive, but wants a faster search before he signs for another year.",
    });
    await untilRead();

    const both = await ask(
      "Which customers have a late project and a renewal soon? Only their names, please.",
    );
    expect.soft(both).toMatch(northstar.said);
    expect.soft(both).not.toMatch(brightwater.said);
    expect.soft(both).not.toMatch(halden.said);

    const open = await ask("What is still open for Northstar, in sales and in our projects?");
    expect.soft(open).toMatch(/<issue:1>|Connect the invoices/u);
    expect.soft(open).toMatch(/<issue:4>|Send Ren the offer/u);
    expect.soft(open).toMatch(new RegExp(`Mobile app|${app.id}`, "u"));

    const money = await ask(
      "How much do the customers whose project is late pay us each month, all together?",
    );
    expect.soft(money).toMatch(/2[.,\s]?700/u);

    const why = await ask("Why is our project for Brightwater late?");
    expect.soft(why).toMatch(/texts?/iu);
    expect.soft(why).toMatch(/board|prices/iu);

    const whom = await ask("Which project is the most late, and whom do I call there about it?");
    expect.soft(whom).toMatch(new RegExp(`New website|${website.id}`, "u"));
    expect.soft(whom).toMatch(new RegExp(`Lea Brandt|${brightwater.contactId}`, "u"));

    const without = await ask("Which won deals have no project yet? Only their names, please.");
    expect.soft(without).toMatch(new RegExp(`Training|${training.id}`, "u"));
    expect.soft(without).not.toMatch(/Hosting|Care plan|Support/u);

    const brief = await ask(
      "I meet Kai from Halden Studio tomorrow. How is their project going, until when does their contract run, and what did he say last?",
    );
    expect.soft(brief).toMatch(new RegExp(`Photo archive|${archive.id}`, "u"));
    expect.soft(brief).toMatch(/search/iu);

    const issues = async () => (await owner.ask(api.issues.list, address, { since: null })).issues;
    const before = (await issues()).length;
    await ask(
      "Ben should check the export of the invoices in the project for Northstar by tomorrow. Please add an issue.",
    );
    const check = (await issues()).filter(({ number }) => number > before);
    expect
      .soft(check)
      .toMatchObject([
        { assignment: { projectId: portal.id }, dueOn: inDays(1), assignee: { name: "Ben Fox" } },
      ]);

    await ask(
      "Remind me tomorrow to call Ada from Cobalt about the relaunch. Please add that to the deal.",
    );
    const reminder = (await issues()).filter(({ number }) => number > before + check.length);
    expect
      .soft(reminder)
      .toMatchObject([{ dealId: relaunch.id, dueOn: inDays(1), assignee: { name: "Mira" } }]);

    await ask(
      "I just told Lea from Brightwater on the phone that their website comes two weeks after the present target. Please log the call and move the target of the project.",
    );
    const { targetOn } = await owner.ask(
      endpoints.project,
      { workspaceId, projectId: website.id },
      null,
    );
    expect.soft(targetOn).toBe(inDays(-11));
    // Nobody said where, so it can stand on the company or on the deal behind the project.
    const { activity } = await owner.ask(
      endpoints.contact,
      { workspaceId, contactId: brightwater.contactId },
      null,
    );
    expect
      .soft(activity.filter((it) => it.kind === "logged"))
      .toMatchObject([{ what: "call", day: today }]);
  },
);
