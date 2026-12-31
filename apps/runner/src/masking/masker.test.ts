import { describe, expect, it } from "vite-plus/test";
import { createMasker, shaOf, SHOWN_BYTES } from "./masker.ts";

const {
  text: masked,
  here: maskedHere,
  draft: maskedDraft,
  input: maskedInput,
  result: shownText,
  call: macCallOf,
} = createMasker(() => []);

const PEM = "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nQmFz\n-----END RSA PRIVATE KEY-----";

const LINE = "MIIEowIBAAKCAQEA".repeat(4);

describe("what signs someone in", () => {
  it.each([
    [`before ${PEM} after`, "before [masked] after"],
    // The rest of a file that was cut.
    ["-----BEGIN PRIVATE KEY-----\nMIIEow", "[masked]"],
    ["sk-ant-api03-abcdefghijklmnop", "[masked]"],
    ["ghp_abcdefghijklmnopqrst", "[masked]"],
    ["xoxb-1234567890-abc", "[masked]"],
    ["AKIAIOSFODNN7EXAMPLE", "[masked]"],
    ["eyJhbGciOiJI.eyJzdWIiOiIx.abc-def", "[masked]"],
    ["id-eyJhbGciOiJI.eyJzdWIiOiIx.abc-def", "id-[masked]"],
    ["postgres://mira:secret99@db/x", "postgres://mira:[masked]@db/x"],
  ])("is left out of %j everywhere", (text, left) => {
    for (const leaveOut of [masked, maskedHere]) {
      expect(leaveOut(text)).toBe(left);
      expect(leaveOut(left)).toBe(left);
    }
  });

  it.each([
    ["Authorization: Bearer abcdefghijklmnopqrst", "Authorization: Bearer [masked]"],
    ["DB_PASSWORD=hunter2000", "DB_PASSWORD=[masked]"],
    ['{"apiKey": "abcd1234"}', '{"apiKey": "[masked]"}'],
    [String.raw`{\"token\":\"abcd1234\"}`, String.raw`{\"token\":\"[masked]\"}`],
    ["AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG", "AWS_SECRET_ACCESS_KEY=[masked]"],
    ['password="abc secret phrase" next', 'password="[masked]" next'],
    ["password: 'it is \"mine\" now'", "password: '[masked]'"],
    ['api_key = b"plainkey9912"', 'api_key = b"[masked]"'],
    // With a type between the name and the value, all of the line after it.
    ['api_key: str = "plainkey9912"', "api_key: str = [masked]"],
    ["password: str | None = 'plain key'", "password: str | None = [masked]"],
    ['api_key: Optional[str] = "plainkey9914"', "api_key: [masked] = [masked]"],
    ['password: str = """plain key"""  # Mine', "password: str = [masked]"],
    ['api_key: "str" = "plainkey9916"', 'api_key: "[masked]" = [masked]'],
    ["pin_token: int = 76439813\nnext = 1", "pin_token: int = [masked]\nnext = 1"],
    ["const token: number = 76439813;", "const token: [masked] = [masked]"],
    ['const token: string = "plainkey9912";', "const token: [masked] = [masked]"],
    ["token?: () => string = () => `plainkey`", "token?: () => string = [masked]"],
    ['api_key:str="plainkey9912"', "api_key:[masked]"],
    ['token := "plainkey9912"', "token := [masked]"],
    [
      String.raw`{"text":"pin_token: int = 7643\nnext = \"a\""}`,
      String.raw`{"text":"pin_token: int = [masked]\nnext = \"a\""}`,
    ],
    // What only looks like a type.
    ['echo "secret: YWJjZGVm=" && echo "x"', 'echo "secret: [masked]'],
    ['password: hunter2 and token = "abc"', "password: [masked] and token = [masked]"],
    ["secret: YWJjZGVm=\nother: value", "secret: [masked]\nother: value"],
    // The rest of a key that is read without its first line, also as Claude Code numbers lines.
    [`${LINE}\n${LINE}\nQmFz==\n-----END`, "[masked]\n-----END"],
    [`    7→${LINE}\n    8→${LINE}\n`, "    7→[masked]\n"],
  ])("is left out of %j only where it comes from this computer", (text, left) => {
    expect(maskedHere(text)).toBe(left);
    expect(maskedHere(left)).toBe(left);
    expect(masked(text)).toBe(text);
  });

  it("leaves ordinary text alone", () => {
    const sha = "0123456789abcdef".repeat(4);
    const text = `The token of the task is skipped: https://example.com:8080/a@b, sk-12, ${sha}.`;
    expect(maskedHere(text)).toBe(text);
    const code = 'name: str = "Mira"\nconst size: number = 76439813;';
    expect(maskedHere(code)).toBe(code);
  });

  it("is no code of a call of Runhall, whatever its names are", () => {
    const input = {
      pageToken: "abcdefghijkl",
      password: "from the form",
      command: [
        'token = os.environ["MY_TOKEN"]',
        "const token = await getToken();",
        'api_key: str = "plainkey9912"',
        'const token: string = "plainkey9912";',
        'pin_token: int = 76439813; api_key: "str" = """plainkey9916"""',
        'API_KEY="$(cat key)" password=hunter2000 ./run',
        'fetch(url, { headers: { Authorization: "Bearer abcdefghijklmnopqrst" } })',
        "postgres://app:${DB_PASSWORD}@db/x postgres://app:$DB_PASSWORD@db/x",
        "postgres://app:${DB2_PASSWORD}@db/x postgres://app:$DB2_PASSWORD@db/x",
        "postgres://app:{{db2_password}}@db/x postgres://app:<password2>@db/x",
        `${LINE}\n${LINE}`,
      ].join("\n"),
    };
    expect(maskedInput(input)).toBe(JSON.stringify(input));
    expect(maskedInput({ text: [{ body: PEM }] })).toBe('{"text":[{"body":"[masked]"}]}');
    expect(maskedInput({ users: [{ ghp_abcdefghijklmnopqrst: true }] })).toBe(
      '{"users":[{"[masked]":true}]}',
    );
  });

  it("waits with the end of a draft until it is clear", () => {
    expect(maskedDraft("The key is sk-ant-api")).toBe("The key is ");
    expect(maskedDraft("Look:\n-----BEGIN RSA PRIVATE KEY-----\nMIIEow QmFz")).toBe("Look:\n");
    expect(maskedDraft(`Look: ${PEM} and more`)).toBe("Look: [masked] and ");
    expect(maskedDraft("Write token = getToken() now")).toBe("Write token = getToken() ");
  });
});

const sha = (input: Parameters<typeof shaOf>[0]) => shaOf(input, "/tmp");

describe("a call as Runhall may see it", () => {
  it("is the same for equal inputs in another order, and not for others", () => {
    expect(sha({ a: 1, b: { c: 2, d: 3 } })).toBe(sha({ b: { d: 3, c: 2 }, a: 1 }));
    expect(sha({ a: "password=one1" })).not.toBe(sha({ a: "password=two2" }));
    expect(sha({ a: [1, 2] })).not.toBe(sha({ a: [2, 1] }));
    expect(shaOf({}, "/tmp/token=alpha")).not.toBe(shaOf({}, "/tmp/token=bravo"));
  });

  it("says what is hidden, and stays below its limit over all fields", () => {
    const long = "ü".repeat(SHOWN_BYTES);
    const call = macCallOf("X", { token: "abc", one: long, two: long }, "linux");
    expect(call).toMatchObject({ isMasked: true, isCut: true, input: { token: "[masked]" } });
    expect(Buffer.byteLength(JSON.stringify(call.input))).toBeLessThan(SHOWN_BYTES + 200);
    expect(JSON.stringify(call.input)).not.toContain("\uFFFD");
    expect(macCallOf("X", { command: "ls" }, "linux")).toMatchObject({
      isMasked: false,
      isCut: false,
    });
  });

  it("shows the rest of a command after a name with a type", () => {
    const command = 'curl -H "X-Token: abcd1234" "https://x.test/?a=1"; rm -rf build';
    expect(macCallOf("Bash", { command }, "macos").input).toEqual({
      command: command.replace("abcd1234", "[masked]"),
    });
    const content = "pin_token: int = 76439813";
    expect(macCallOf("Write", { content }, "macos").input).toEqual({
      content: "pin_token: int = [masked]",
    });
  });

  it("has a result without a cut character or one that the database refuses", () => {
    expect(shownText("a\0b")).toBe("ab");
    expect(shownText("x" + "ü".repeat(SHOWN_BYTES))).toMatch(/^xü+\n\[Cut here\./u);
  });
});

/** In microseconds on a core. Waiting for one does not count. */
const SECOND = 1_000_000;

describe("a long text", () => {
  it("with several signs still hides what comes after an escaped end of a line", () => {
    const text = String.raw`token: === {"password":"a=b\nMARK"}`;
    expect(shownText(text)).not.toContain("MARK");
  });

  // The shorter one takes seconds when it goes wrong, and the longer one would never end.
  it.each([37, 5000])("with %i signs in a row is masked at once", (count) => {
    const text = `Checking the token: ${"=".repeat(count)}\n`;
    const start = process.threadCpuUsage();
    expect(shownText(text)).toBe("Checking the token: [masked]\n");
    expect(process.threadCpuUsage(start).user).toBeLessThan(SECOND);
  });

  it.each(["token: ==== hunter2000", "token: ===hunter2000", "token: a ==== b = hunter2000"])(
    "with several signs still hides the value of %j",
    (text) => {
      expect(shownText(text)).not.toContain("hunter");
    },
  );

  it("with many beginnings of a token in one word is masked at once", () => {
    const text = "eyJ-".repeat(100_000);
    const start = process.threadCpuUsage();
    expect(masked(text)).toBe(text);
    expect(masked(text + ".eyJzdWIiOiIx.abc")).toBe("[masked]");
    expect(process.threadCpuUsage(start).user).toBeLessThan(SECOND);
  });

  it("without a space is masked at once while it is written", () => {
    const start = process.threadCpuUsage();
    expect(maskedDraft("Look " + "a".repeat(50_000) + " b")).toBe(
      "Look " + "a".repeat(50_000) + " ",
    );
    expect(process.threadCpuUsage(start).user).toBeLessThan(SECOND);
  });
});

describe("what signs this computer in", () => {
  it("is left out by its value, also the one of before", () => {
    let secrets = ["the-first-login-token", "short"];
    const { text } = createMasker(() => secrets);
    secrets = ["the-second-login-token"];
    expect(text("the-first-login-token, the-second-login-token, short")).toBe(
      "[masked], [masked], short",
    );
  });

  it("is read again for whatever leaves next, and before a program starts", async () => {
    let secret = "the-first-login-token";
    const { text, learn } = createMasker(() => [secret]);
    secret = "the-second-login-token";
    learn();
    secret = "the-third-login-token";
    expect(text("the-second-login-token the-third-login-token")).toBe("[masked] [masked]");
    await Promise.resolve();
    secret = "the-fourth-login-token";
    expect(text("the-fourth-login-token")).toBe("[masked]");
  });
});
