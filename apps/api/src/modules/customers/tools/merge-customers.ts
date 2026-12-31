import { customerKind, isToChoose, movesInWords, uuid } from "@company/shared";
import type { MergeProperty } from "@company/shared";
import { z } from "zod";
import { idsIn, prepared, saved, signerOf, unchanged } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { listOf } from "../../tools/wording.text.ts";
import type { CompanyRow, ContactRow } from "../activity.schemas.ts";
import { customerWith } from "../by-name.service.ts";
import { mergeOf } from "../merge.service.ts";

const input = z.object({
  kind: customerKind,
  stays: z.string(),
  other: z.string(),
  take: z.array(z.string()).optional(),
});

/** The keys of the properties that a call names, or why one is not to choose. */
function keysOf(properties: Array<MergeProperty>, given: Array<string>): Array<string> | string {
  const open = properties.filter(isToChoose);
  const keys: Array<string> = [];
  for (const name of given) {
    const found = open.find(({ label }) => label.toLowerCase() === name.trim().toLowerCase());
    if (!found) {
      return open.length === 0
        ? "The two differ in nothing that is to choose. Leave out take."
        : `“${name}” is not to choose. The two differ in ${listOf(open.map(({ label }) => label))}.`;
    }
    keys.push(found.key);
  }
  return keys;
}

/** Whom a merge names: the two, and the owner, main contact or company that one passes on. */
const namedIn = (row: CompanyRow | ContactRow) => [
  row.id,
  row.owner,
  "mainContact" in row ? row.mainContact : row.company,
];

async function planMerge(
  call: Call,
  { kind, take = [], ...given }: z.output<typeof input>,
): Promise<Approvable | string> {
  const { records } = call;
  const [stays, other] = [
    await customerWith(records, kind, given.stays),
    await customerWith(records, kind, given.other),
  ];
  if (typeof stays === "string" || typeof other === "string") {
    return unchanged([stays, other].filter((it) => typeof it === "string").join(" "));
  }
  if (stays.id === other.id) {
    return unchanged(
      uuid.parse(given.stays.trim()) === uuid.parse(given.other.trim())
        ? `stays and other are the same ${kind}.`
        : "These two are one already.",
    );
  }
  const { preview, save } = await mergeOf(records, kind, { id: stays.id, otherId: other.id });
  const keys = keysOf(preview.properties, take);
  if (typeof keys === "string") {
    return unchanged(keys);
  }
  const { stays: kept, other: gone, properties, agents } = preview;
  const moves = movesInWords(preview);
  return {
    title: `Merge the ${kind} “${gone.name}” into “${kept.name}”`,
    content: {
      kind: "fields",
      fields: [
        ...properties.flatMap((it) => {
          if (isToChoose(it)) {
            const [first, second] = keys.includes(it.key)
              ? [it.other, it.stays]
              : [it.stays, it.other];
            return [{ name: it.label, value: `${first}, not ${second}` }];
          }
          return it.stays === null && it.other !== null
            ? [{ name: it.label, value: `${it.other}, which was empty` }]
            : [];
        }),
        ...(moves.length > 0 ? [{ name: "Goes along", value: listOf(moves) }] : []),
        ...(agents.length > 0
          ? [
              {
                name: "Threads",
                value: `${listOf(agents)} worked on both. The thread for “${gone.name}” becomes an ordinary one.`,
              },
            ]
          : []),
        { name: "For good", value: "It cannot be undone. Old links lead to the one that stays." },
      ],
    },
    plan: { ids: idsIn([stays, other].map(namedIn)) },
    run: async () => {
      await save(signerOf(call), keys);
      const name = keys.includes("name") ? gone.name : kept.name;
      return saved({
        text: `Merged the ${kind} “${gone.name}” into “${kept.name}”.`,
        customer: { kind, id: kept.id, name },
      });
    },
  };
}

/** It starts on Ask, because it cannot be undone. */
export const mergeCustomers = writes({
  setting: {
    title: "Merge companies and contacts",
    about: "Makes two companies or two contacts one. It cannot be undone.",
  },
  description:
    "Makes two companies or two contacts one, for everyone and for good, under your name. Read both first with read_customer. stays and other are their IDs. Everything of other goes to the one that stays: its contacts, deals, projects, issues, addresses, labels, own fields, links, activity and followers. An empty property gets the value of other. Where both have a value and differ, that of stays counts, except for those in take, such as Name, Website or the name of an own field. For a contact, First address is the one to write to. Do it only when someone asks for it, and ask when you are not sure that the two are the same.",
  input,
  // Nobody adds anything to the one that goes.
  exclusive: () => true,
  ...prepared(planMerge),
});
