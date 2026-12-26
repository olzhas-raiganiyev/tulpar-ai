import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { noSandbox } from "@harness/core";
import { describe, expect, it } from "vitest";
import { captureIo, tempDir } from "./__tests__/fake.js";
import { check } from "./eval/graders.js";
import type { WebHit } from "./eval/web.js";
import { evalCommand } from "./eval.js";

const repo = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const hit = (host: string, path: string, over: Partial<WebHit> = {}): WebHit => ({
  method: "GET",
  host,
  path,
  query: {},
  body: {},
  status: 200,
  ...over,
});

describe("links_opened: ссылки отчёта (S-05)", () => {
  const test = async (text: string, web: WebHit[], n = 1) => {
    const { dir, cleanup } = tempDir("harness-links-");
    try {
      writeFileSync(join(dir, "report.md"), text);
      const c = { type: "links_opened", path: "report.md", n };
      const run = { answer: "", commands: [], metrics: {}, web, approvals: [] };
      return (await check(c, dir, new Map(), run, noSandbox)).ok;
    } finally {
      cleanup();
    }
  };

  it("каждая ссылка — на страницу, которую открывали", async () => {
    const seen = [hit("a.test", "/x"), hit("b.test", "/")];
    expect(
      await test("Цена 5 ([сайт](http://a.test/x)). Ещё: http://b.test/, http://a.test/x.", seen, 2),
    ).toBe(true);
    expect(await test("http://a.test/x и http://a.test/vydumano", seen)).toBe(false);
    expect(await test("http://a.test/x", seen, 2)).toBe(false);
  });

  it("нет ссылок или страница не открылась — не засчитано", async () => {
    expect(await test("Просто текст", [hit("a.test", "/x")])).toBe(false);
    expect(await test("http://a.test/x", [hit("a.test", "/x", { status: 404 })])).toBe(false);
  });
});

describe.each([
  ["research", 5],
  ["optional", 4],
])("harness eval --set %s", (set, n) => {
  it("эталоны проходят, без решения — ни одной", async () => {
    const io = captureIo();
    const { dir, cleanup } = tempDir(`harness-${set}-`);
    try {
      const tasks = join(repo, "evals", `tasks-${set}`);
      expect(await evalCommand(["--tasks-dir", tasks, "--self-test"], { io, env: {}, cwd: dir })).toBe(0);
    } finally {
      cleanup();
    }
    expect(io.stdout()).toContain(`Итог самопроверки: ${n}/${n}`);
    expect(io.stdout()).not.toContain("без решения=pass");
  }, 60_000); // проверки по многу раз запускают python
});
