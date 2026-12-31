import { describe, expect, it } from "vite-plus/test";
import { pathIn } from "../computers/folders.rules.ts";
import { downloadHeader, freeName, safeName } from "./files.rules.ts";
import { filesText } from "./files.text.ts";

describe("the name of a file", () => {
  it.each([
    ["report.pdf", "report.pdf"],
    [String.raw`C:\Users\mira\report.pdf`, "report.pdf"],
    ["../../.ssh/authorized_keys", "authorized_keys"],
    ["..", "file"],
    ["", "file"],
    ["folder/", "file"],
    ["pay\nroll\0.csv", "payroll.csv"],
    // Shown from right to left, this one would look like a picture.
    ["invoice\u202Egnp.exe", "invoicegnp.exe"],
    ["Gehälter 2026 📈.xlsx", "Gehälter 2026 📈.xlsx"],
    [".env", ".env"],
  ])("turns %j into %j", (given, name) => {
    expect(safeName(given)).toBe(name);
  });

  it("fits a folder and keeps its ending", () => {
    const name = safeName("📈".repeat(300) + ".xlsx");
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(200);
    expect(name).toMatch(/📈\.xlsx$/u);
    expect(name.isWellFormed()).toBe(true);
  });

  it("gets a number when the thread has it already", () => {
    expect(freeName("report.pdf", new Set())).toBe("report.pdf");
    expect(freeName("report.pdf", new Set(["report.pdf", "report 2.pdf"]))).toBe("report 3.pdf");
    expect(freeName("Makefile", new Set(["Makefile"]))).toBe("Makefile 2");
  });

  it("cannot add anything to the header of a download", () => {
    const header = downloadHeader('a"; filename="b.html\r\nx: y 📈');
    expect(header).not.toMatch(/[\r\n]/u);
    expect(header.split('"')).toHaveLength(3);
    expect(header).toMatch(/^attachment; /u);
    expect(downloadHeader("Gehälter (1).csv")).toBe(
      `attachment; filename="Geh_lter _1_.csv"; filename*=UTF-8''Geh%C3%A4lter%20%281%29.csv`,
    );
  });
});

it("finds a file where a command of the thread would", () => {
  const found = ["a b.csv", "/etc/hosts", "~/a.csv", "~", "~a"].map((path) => pathIn("7", path));
  expect(found).toEqual(["threads/7/a b.csv", "/etc/hosts", "./a.csv", ".", "threads/7/~a"]);
});

it("tells the model which files came with a message, and where they are", () => {
  const files = [
    { id: "0d9f3a52-7c1e-4b57-9a57-3f5a3d1c2b10", name: "a.csv", size: 12 },
    { id: "5b1c8e77-2f0a-4c0e-8f62-9b1f4f0a7d21", name: "b.pdf", size: 1_250_000 },
  ];
  expect(filesText(files)).toBe(
    "\n\n[Sent with files: inputs/0d9f3a52/a.csv (12 bytes), inputs/5b1c8e77/b.pdf (1.3 MB)]",
  );
  expect(filesText([])).toBe("");
});
