import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, expect, test } from "vite-plus/test";
import { rules } from "./runhall.ts";

RuleTester.describe = describe;
RuleTester.it = (name, run) => {
  // oxlint-disable-next-line vitest/valid-title -- the name is the code that a test looks at
  test(name, () => {
    expect(run).not.toThrow();
  });
};
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });
const errors = (...ids: Array<string>) => ids.map((messageId) => ({ messageId }));

tester.run("explained-disable", rules["explained-disable"], {
  valid: [
    "// oxlint-disable-next-line no-alert -- The page has no dialog of its own.\nalert(1);",
    "// This is not oxlint-disable.\nf();",
    "// oxlint-enable no-alert\nf();",
  ],
  invalid: [
    { code: "// oxlint-disable-next-line no-alert\nalert(1);", errors: errors("why") },
    { code: "/* eslint-disable no-alert -- */\nalert(1);", errors: errors("why") },
  ],
});

tester.run("no-lost-callback", rules["no-lost-callback"], {
  valid: [
    "edit.mutate(input);",
    "edit.mutate(input, { onSuccess: () => { setWritten(null); } });",
    "useMutation({ mutationFn, onSuccess: (saved) => client.setQueryData(key, saved) });",
    "void edit.mutateAsync(input).then((saved) => { client.setQueryData(key, saved); });",
  ],
  invalid: [
    {
      code: "edit.mutate(input, { onSuccess: (saved) => { client.setQueryData(key, saved); } });",
      errors: errors("cache"),
    },
    {
      code: "void edit.mutateAsync(input, { onSuccess: (saved) => { client.setQueryData(key, saved); } });",
      errors: errors("cache"),
    },
    {
      code: "mutate(input, { onSettled(saved) { if (saved) { client.setQueriesData(key, saved); } } });",
      errors: errors("cache"),
    },
  ],
});

tester.run("named-icon", rules["named-icon"], {
  valid: [
    '<IconButton size="icon-lg" label="Send" />;',
    '<Button size="sm" aria-label={`Restore ${name}`}>Restore</Button>;',
    '<Hint label="Bold"><Toggle size="sm" aria-label="Bold" /></Hint>;',
    "<span title={name}>{name}</span>;",
    '<Hint label="Write"><a className={buttonVariants({ size: "icon-sm" })} /></Hint>;',
    '<Hint label="Pages"><button aria-label="Pages"><Plus aria-hidden /></button></Hint>;',
    '<button aria-label="Open Billing"><Box aria-hidden /> Billing</button>;',
    '<Badge size="iconic" />;',
    'buttonVariants({ size: "sm", variant: "icon" });',
    '<Transaction aria-label="Paid" title="Paid in June" />;',
    '<Triggered aria-label="Paid" title="Paid in June" />;',
    // Only a guess could tell what these are.
    '<Button size={size} aria-label="Close">{icon}</Button>;',
  ],
  invalid: [
    { code: '<Button size="icon-sm" aria-label="Close" />;', errors: errors("icon") },
    {
      code: '<Button size="icon" aria-label="Close"><X aria-hidden /></Button>;',
      errors: errors("icon"),
    },
    { code: '<button aria-label="Close"><X aria-hidden /></button>;', errors: errors("icon") },
    {
      code: 'const look = buttonVariants({ variant: "ghost", size: "icon" });',
      errors: errors("icon"),
    },
    { code: '<DropdownMenuTrigger aria-label="More" title="More" />;', errors: errors("title") },
    { code: '<LinkButton size={isSmall ? "sm" : "icon"} to={to} />;', errors: errors("icon") },
    { code: '<button aria-label="Close" title="Close" />;', errors: errors("title") },
  ],
});

tester.run("check-aborted", rules["check-aborted"], {
  valid: [
    "function f(signal) { signal.addEventListener('abort', stop); if (signal.aborted) { stop(); } }",
    "function f(signal) { if (signal.aborted) { return; } signal.addEventListener('abort', stop); }",
    "async function f(signal) { while (!signal.aborted) { await new Promise((resolve) => { signal.addEventListener('abort', resolve); }); } }",
    "async function f(signal) { signal.throwIfAborted(); await once(signal, 'abort'); }",
    "async function f(signal) { signal.addEventListener('abort', stop); if (signal.aborted) { stop(); } for await (const it of all) { if (signal.aborted) { return; } } }",
    "async function f(signal) { for await (const it of all) { if (signal.aborted) { return; } signal.addEventListener('abort', stop); } }",
    "request.addEventListener('load', done);",
    "import { once } from 'node:events'; await once(server, 'listening');",
  ],
  invalid: [
    { code: "const closing = once(io.closing, 'abort');", errors: errors("unchecked") },
    {
      code: "function f(signal) { signal.addEventListener('abort', stop); }",
      errors: errors("unchecked"),
    },
    {
      // It can abort during the wait.
      code: "async function f(signal) { if (signal.aborted) { return; } await listen(); signal.addEventListener('abort', stop); }",
      errors: errors("unchecked"),
    },
    {
      // Whoever aborted before this is heard only after the wait.
      code: "async function f(signal) { signal.addEventListener('abort', stop); await listen(); if (signal.aborted) { stop(); } }",
      errors: errors("unchecked"),
    },
    {
      code: "async function f(signal) { await new Promise((resolve) => { signal.addEventListener('abort', resolve); }); if (signal.aborted) { stop(); } }",
      errors: errors("unchecked"),
    },
    {
      code: "async function f(signal) { signal.addEventListener('abort', stop); for await (const it of all) { if (signal.aborted) { return; } } }",
      errors: errors("unchecked"),
    },
    {
      code: "async function f(signal) { signal.throwIfAborted(); for await (const it of all) { signal.addEventListener('abort', stop); } }",
      errors: errors("unchecked"),
    },
    {
      // The look belongs to what runs later, and to another signal.
      code: "function f(signal, other) { signal.addEventListener('abort', () => signal.aborted); other.aborted; }",
      errors: errors("unchecked"),
    },
  ],
});

tester.run("register-in-order", rules["register-in-order"], {
  valid: [
    '<TextField label="Name" {...form.register("name")} />;',
    "<FieldGroup>{names.map((name) => <TextField key={name} {...register(name)} />)}</FieldGroup>;",
    "<FormField>{(control) => <Input {...control} />}</FormField>;",
  ],
  invalid: [
    {
      code: '<FormField>{(control) => <Input {...control} {...form.register("name")} />}</FormField>;',
      errors: errors("late"),
    },
    {
      code: '<FormField>{(control) => <Input {...control} {...register("name")} />}</FormField>;',
      errors: errors("late"),
    },
  ],
});

tester.run("no-app-clock", rules["no-app-clock"], {
  valid: [
    "const day = new Date(row.day);",
    "const at = new Date(0);",
    "await tx.$queryRaw`SELECT clock_timestamp()`;",
    "performance.now();",
  ],
  invalid: [
    { code: "const at = new Date();", errors: errors("clock") },
    { code: "const at = new Date;", errors: errors("clock") },
    { code: "const until = Date.now() + 1000;", errors: errors("clock") },
  ],
});
