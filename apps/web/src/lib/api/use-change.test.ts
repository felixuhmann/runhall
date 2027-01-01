import { EventEmitter, once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useChange, useConfirmedChange, useSecretChange } from "./use-change.ts";

/** What happened, in its order. */
let log: Array<string>;
let client: QueryClient;

/** What the hook gives when it is drawn once. Its change works without a screen. */
function drawn<Result>(hook: () => Result): Result {
  const results: Array<Result> = [];
  const Probe = () => {
    results.push(hook());
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const [result] = results;
  if (!result) {
    throw new Error("The hook was not drawn.");
  }
  return result;
}

/** Shows something on the screen, which loads again when it is told to. */
async function show(...queryKey: Array<string>) {
  const query = {
    queryKey,
    queryFn: async () => {
      await Promise.resolve();
      log.push(`loaded ${queryKey.join(" ")}`);
      return null;
    },
  };
  new QueryObserver(client, query).subscribe(() => undefined);
  await vi.waitUntil(() => client.getQueryData(queryKey) !== undefined);
}

beforeEach(async () => {
  log = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await Promise.all([show("w", "one", "pages"), show("w", "two", "pages"), show("me")]);
  log = [];
  return () => {
    client.clear();
  };
});

describe("a change to one workspace", () => {
  it("is over once this workspace and the account have loaded again", async () => {
    const { mutateAsync } = drawn(() => useChange("one", () => Promise.resolve("saved")));
    expect(await mutateAsync()).toBe("saved");
    expect(log.toSorted()).toEqual(["loaded me", "loaded w one pages"]);
  });

  it("loads them again when it was refused, too, and only then says so", async () => {
    const { mutateAsync } = drawn(() =>
      useChange("one", () => Promise.reject(new Error("Refused"))),
    );
    await expect(mutateAsync()).rejects.toThrow("Refused");
    expect(log.toSorted()).toEqual(["loaded me", "loaded w one pages"]);
  });

  it.each([
    ["waits for the one before it in the same queue", "names", ["Ana", "Ana saved", "Sam"]],
    ["goes at once without a queue", undefined, ["Ana", "Sam", "Ana saved"]],
  ])("%s", async (_, queue, order) => {
    const { mutateAsync } = drawn(() =>
      useChange(
        "one",
        async (name: string) => {
          log.push(name);
          await wait(5);
          log.push(`${name} saved`);
        },
        queue,
      ),
    );
    await Promise.all([mutateAsync("Ana"), mutateAsync("Sam")]);
    expect(log.filter((line) => !line.startsWith("loaded")).slice(0, 3)).toEqual(order);
  });
});

const nothing = () => undefined;

/** Keeps a hook on a screen, where it can be drawn again. The screen has only what React asks of one. */
function stay<Result>(hook: () => Result) {
  vi.stubGlobal("window", { HTMLIFrameElement: EventTarget });
  const ownerDocument = { nodeType: 9, addEventListener: nothing };
  const place = { nodeType: 1, nodeName: "DIV", tagName: "DIV", addEventListener: nothing };
  const root = createRoot(Object.assign(Object.create(null), place, { ownerDocument }));
  let shown: Result | undefined;
  const Probe = ({ use }: { use: () => Result }) => {
    shown = use();
    return null;
  };
  const draw = (use: () => Result) => {
    flushSync(() => {
      root.render(createElement(QueryClientProvider, { client }, createElement(Probe, { use })));
    });
  };
  draw(hook);
  return {
    draw,
    now: () => {
      if (!shown) {
        throw new Error("The hook was not drawn.");
      }
      return shown;
    },
    close: () => {
      root.unmount();
    },
  };
}

describe("a change that someone confirmed", () => {
  it("goes out as it was confirmed, also when the screen says something else by then", async () => {
    const answers: Array<() => void> = [];
    const held = new Promise<void>((resolve) => {
      answers.push(resolve);
    });
    const before = drawn(() => useChange("one", () => held, "stages"));
    const moveTo = (stage: string) => () =>
      useConfirmedChange(
        "one",
        (to: string) => {
          log.push(`moved to ${to}, asked for ${stage}`);
          return Promise.resolve(to);
        },
        stage,
        "stages",
      );
    const screen = stay(moveTo("Qualified"));
    const first = before.mutateAsync();
    const confirmed = screen.now().mutateAsync();
    screen.draw(moveTo("Negotiation"));
    expect(screen.now()).toMatchObject({ isPending: true, sent: "Qualified" });
    answers[0]?.();
    await first;
    expect(await confirmed).toBe("Qualified");
    expect(log).toContain("moved to Qualified, asked for Qualified");
    await vi.waitUntil(() => !screen.now().isPending);
    expect(screen.now().sent).toBeUndefined();
  });
});

const kept = () => client.getMutationCache().getAll();

describe("a change with a secret", () => {
  const SECRET = "a-secret-of-the-provider";

  /** The form, and what ends the change that it sent. */
  const sendIn = (hook: typeof useChange | typeof useSecretChange) => {
    const answers = new EventEmitter();
    const answered = once(answers, "success").then(() => null);
    const form = stay(() => hook("one", (_: { key: string }) => answered));
    const ended = Promise.allSettled([form.now().mutateAsync({ key: SECRET })]);
    expect(kept().map(({ state }) => state.variables)).toEqual([{ key: SECRET }]);
    return {
      close: form.close,
      end: async (how: "success" | "refusal") => {
        // `once` rejects with an error.
        answers.emit(how === "success" ? "success" : "error", new Error("Refused"));
        await ended;
      },
    };
  };

  it.each(["success", "refusal"] as const)(
    "is forgotten after %s as soon as the form closes",
    async (how) => {
      const { close, end } = sendIn(useSecretChange);
      await end(how);
      close();
      await wait(20);
      expect(kept()).toEqual([]);
    },
  );

  it.each(["success", "refusal"] as const)(
    "is forgotten after %s when the form closed before",
    async (how) => {
      const { close, end } = sendIn(useSecretChange);
      close();
      await wait(20);
      expect(kept()).toHaveLength(1);
      await end(how);
      await wait(20);
      expect(kept()).toEqual([]);
    },
  );

  it("would stay in the cache for minutes with any other change", async () => {
    const { close, end } = sendIn(useChange);
    await end("success");
    close();
    await wait(20);
    expect(kept()).toHaveLength(1);
  });
});
