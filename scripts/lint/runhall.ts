// Rules that only this repository needs. Each stands for faults that were fixed here before.
import { definePlugin, defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

type Node = ESTree.Node;

const isFunction = (node: Node) => node.type.includes("Function");

const isText = (node: Node | undefined, value: string) =>
  node?.type === "Literal" && node.value === value;

/** The name of what is called: `mutate` for `mutate()`, `edit.mutate()` and `edit?.mutate()`. */
function calledName({ callee }: ESTree.CallExpression) {
  if (callee.type === "Identifier") {
    return callee.name;
  }
  return callee.type === "MemberExpression" && callee.property.type === "Identifier"
    ? callee.property.name
    : null;
}

function above(node: Node, isWanted: (it: Node) => boolean) {
  let at: Node | null = node.parent;
  while (at && !isWanted(at)) {
    at = at.parent;
  }
  return at;
}

const directive = /^\s*(?:oxlint|eslint)-disable/u;

/** Says why a rule is off where it is off, after two dashes. */
const explainedDisable = defineRule({
  meta: {
    type: "problem",
    messages: { why: "Say why after the rule, as in: -- The list never changes order." },
  },
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        if (directive.test(comment.value) && !/\s--\s+\S/u.test(comment.value)) {
          context.report({ loc: comment.loc, messageId: "why" });
        }
      }
    },
  }),
});

/**
 * TanStack Query runs the callbacks given to `mutate()` and `mutateAsync()` after the reload of
 * `useChange`, and not at all once the screen is gone. So an answer written there overwrites something
 * newer. It sees only callbacks that stand in the call. What waits for the promise of `mutateAsync()`
 * also comes after the reload, but is not seen, and neither is a callback with a name.
 */
const noLostCallback = defineRule({
  meta: {
    type: "problem",
    messages: {
      cache:
        "This runs after the reload, so an older answer can replace a newer one. Write it where the change is sent, as sendAndShow does.",
    },
  },
  create: (context) => ({
    CallExpression(node) {
      const name = calledName(node);
      if (
        (name === "setQueryData" || name === "setQueriesData") &&
        above(
          node,
          (it) =>
            it.type === "ObjectExpression" &&
            it.parent.type === "CallExpression" &&
            it.parent.arguments[1] === it &&
            ["mutate", "mutateAsync"].includes(calledName(it.parent) ?? ""),
        )
      ) {
        context.report({ node, messageId: "cache" });
      }
    },
  }),
});

/**
 * A signal that has aborted already never says so again. So someone has to look at it with no wait
 * between that and the listener. It goes by the order of the text and by the name of the signal, so it
 * does not see that a branch is left out, that a look does nothing, or that another function looks.
 */
const checkAborted = defineRule({
  meta: {
    type: "problem",
    messages: {
      unchecked:
        "Nobody hears an abort that came before this. Look at {{signal}}.aborted right after it.",
    },
  },
  create(context) {
    /** What `new Promise` runs belongs to the function around it, because it runs at once. */
    const functionOf = (node: Node) =>
      above(
        node,
        (it) =>
          it.type === "Program" ||
          (isFunction(it) &&
            !(
              it.parent?.type === "NewExpression" &&
              it.parent.callee.type === "Identifier" &&
              it.parent.callee.name === "Promise"
            )),
      );
    const listeners: Array<{ node: Node; signal: string }> = [];
    const looks: Array<{ node: Node; signal: string }> = [];
    const waits: Array<Node> = [];
    return {
      CallExpression(node) {
        const { callee, arguments: given } = node;
        const name = calledName(node);
        const [first, second] = given;
        if (
          name === "addEventListener" &&
          callee.type === "MemberExpression" &&
          isText(first, "abort")
        ) {
          listeners.push({ node, signal: context.sourceCode.getText(callee.object) });
        } else if (
          name === "once" &&
          callee.type === "Identifier" &&
          first &&
          isText(second, "abort")
        ) {
          listeners.push({ node, signal: context.sourceCode.getText(first) });
        }
      },
      MemberExpression(node) {
        if (
          node.property.type === "Identifier" &&
          ["aborted", "throwIfAborted"].includes(node.property.name)
        ) {
          looks.push({ node, signal: context.sourceCode.getText(node.object) });
        }
      },
      AwaitExpression(node) {
        waits.push(node);
      },
      ForOfStatement(node) {
        if (node.await) {
          waits.push(node.right);
        }
      },
      "Program:exit"() {
        for (const { node, signal } of listeners) {
          const place = functionOf(node);
          const isSeen = looks.some(
            (look) =>
              look.signal === signal &&
              functionOf(look.node) === place &&
              !waits.some(
                (wait) =>
                  functionOf(wait) === place &&
                  (look.node.range[0] < node.range[0]
                    ? wait.range[0] > look.node.range[0] && wait.range[1] < node.range[0]
                    : // Also the wait that the listener itself is in.
                      wait.range[1] > node.range[0] && wait.range[1] < look.node.range[0]),
              ),
          );
          if (!isSeen) {
            context.report({ node, messageId: "unchecked", data: { signal } });
          }
        }
      },
    };
  },
});

/** What someone presses, by its real name, so that a `Transaction` is not among them. */
const pressed = new Set([
  "a",
  "button",
  "Button",
  "Link",
  "LinkButton",
  "PendingButton",
  "InputGroupButton",
  "SidebarMenuButton",
  "SidebarGroupAction",
  "SidebarMenuAction",
  "Toggle",
  "ToggleGroupItem",
  "AlertDialogTrigger",
  "CollapsibleTrigger",
  "ComboboxTrigger",
  "DialogTrigger",
  "DropdownMenuTrigger",
  "PopoverTrigger",
  "SelectTrigger",
  "SheetTrigger",
  "TabsTrigger",
]);

/** The sizes of `buttonVariants` for a button with only an icon. */
const iconSize = /(["'`])icon(?:-(?:xs|sm|lg))?\1/u;

const nameOf = ({ name }: ESTree.JSXOpeningElement) =>
  name.type === "JSXIdentifier" ? name.name : null;

function attributesOf(node: ESTree.JSXOpeningElement) {
  return new Map(
    node.attributes.flatMap((it) =>
      it.type === "JSXAttribute" && it.name.type === "JSXIdentifier"
        ? [[it.name.name, it] as const]
        : [],
    ),
  );
}

const hasHint = (node: Node) =>
  above(node, (it) => it.type === "JSXElement" && nameOf(it.openingElement) === "Hint") !== null;

/** Whether there is something in it, and all of it is hidden from a screen reader. */
function hasOnlyIcons({ children }: ESTree.JSXElement) {
  const shown = children.filter((it) => it.type !== "JSXText" || it.value.trim() !== "");
  return (
    shown.length > 0 &&
    shown.every(
      (it) => it.type === "JSXElement" && attributesOf(it.openingElement).has("aria-hidden"),
    )
  );
}

/**
 * A button with only an icon says nothing by itself. `IconButton` and `IconLink` name it for a screen
 * reader and in the tooltip. `title` would be a second kind of tooltip, which no keyboard opens. It
 * goes by what is written in the place itself, so it does not see a size or an icon that comes from a
 * variable, or a button that a class makes small.
 */
const namedIcon = defineRule({
  meta: {
    type: "problem",
    messages: {
      icon: "Use IconButton or IconLink, or put it in a Hint. They tell its name in a tooltip. This rule does not see a size or an icon that comes from a variable.",
      title: "Show it with Hint, the tooltip of the app. Nobody reads a title with the keyboard.",
    },
  },
  create: (context) => ({
    JSXElement(node) {
      const { openingElement } = node;
      const name = nameOf(openingElement);
      const given = attributesOf(openingElement);
      const size = given.get("size");
      const isIcon = size?.value && iconSize.test(context.sourceCode.getText(size.value));
      const isPressed = name !== null && pressed.has(name);
      if (
        name !== "IconButton" &&
        (isIcon || (isPressed && given.has("aria-label") && hasOnlyIcons(node))) &&
        !hasHint(node)
      ) {
        context.report({ node: size && isIcon ? size : openingElement, messageId: "icon" });
      }
      const title = given.get("title");
      if (title && given.has("aria-label") && isPressed) {
        context.report({ node: title, messageId: "title" });
      }
    },
    CallExpression(node) {
      const [look] = node.arguments;
      if (
        calledName(node) === "buttonVariants" &&
        look?.type === "ObjectExpression" &&
        look.properties.some(
          (it) =>
            it.type === "Property" &&
            it.key.type === "Identifier" &&
            it.key.name === "size" &&
            iconSize.test(context.sourceCode.getText(it.value)),
        ) &&
        !hasHint(node)
      ) {
        context.report({ node, messageId: "icon" });
      }
    },
  }),
});

/** Several processes run with clocks that differ, and a transaction may wait long for its lock. */
const noAppClock = defineRule({
  meta: {
    type: "problem",
    messages: {
      clock: "Take the time from the database: a default, now() or clock_timestamp().",
    },
  },
  create: (context) => ({
    NewExpression(node) {
      if (
        node.callee.type === "Identifier" &&
        node.callee.name === "Date" &&
        node.arguments.length === 0
      ) {
        context.report({ node, messageId: "clock" });
      }
    },
    CallExpression(node) {
      if (
        calledName(node) === "now" &&
        node.callee.type === "MemberExpression" &&
        node.callee.object.type === "Identifier" &&
        node.callee.object.name === "Date"
      ) {
        context.report({ node, messageId: "clock" });
      }
    },
  }),
});

/**
 * After a refused submit, react-hook-form moves the focus to the first wrong field in the order of
 * `register`. A call in a function that is the content of an element runs after all the others.
 */
const registerInOrder = defineRule({
  meta: {
    type: "problem",
    messages: {
      late: "This field registers after the ones below it, so a refused form focuses the wrong one. Use TextField.",
    },
  },
  create: (context) => ({
    JSXSpreadAttribute(node) {
      const around = above(node, isFunction);
      if (
        node.argument.type === "CallExpression" &&
        calledName(node.argument) === "register" &&
        around?.parent?.type === "JSXExpressionContainer" &&
        around.parent.parent.type === "JSXElement"
      ) {
        context.report({ node, messageId: "late" });
      }
    },
  }),
});

export const rules = {
  "explained-disable": explainedDisable,
  "no-lost-callback": noLostCallback,
  "check-aborted": checkAborted,
  "named-icon": namedIcon,
  "register-in-order": registerInOrder,
  // Off until the repositories take their times from the database.
  "no-app-clock": noAppClock,
};

export default definePlugin({ meta: { name: "runhall" }, rules });
