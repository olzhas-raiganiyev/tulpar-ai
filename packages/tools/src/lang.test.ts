import { existsSync } from "node:fs";
import { join } from "node:path";
import { setLang } from "@harness/protocol/lang";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeWs, type Ws } from "./__tests__/helpers.js";
import { documentsProject, envPython } from "./documents.js";
import { defaultSandbox } from "./sandbox.js";

const CYRILLIC = /[а-яё]/i;
const env = join(documentsProject(), ".venv");
let ws: Ws;
beforeEach(() => {
  setLang("en");
  ws = makeWs({ documentsEnv: env });
});
afterEach(() => {
  setLang("ru");
  ws.cleanup();
});

describe("инструменты на английском (P7-05)", () => {
  it("ошибки, пустые ответы и неверные аргументы", async () => {
    ws.file("a.txt", "one\ntwo\n");
    const calls: Array<[string, Record<string, unknown>]> = [
      ["read_file", { path: "none.txt" }],
      ["read_file", { path: "a.txt", offset: 99 }],
      ["read_file", {}],
      ["edit_file", { path: "a.txt", old_text: "three", new_text: "x" }],
      ["grep", { pattern: "zzz" }],
      ["glob", { pattern: "*.zzz" }],
      ["bash", { command: "exit 3" }],
      ["write_file", { path: "/etc/x", content: "x" }],
    ];
    for (const [tool, args] of calls) {
      const { content } = await ws.run(tool, args);
      expect([tool, content]).toEqual([tool, expect.not.stringMatching(CYRILLIC)]);
    }
  });

  it.skipIf(!existsSync(envPython(env)))(
    "документы: чтение и сверка; язык сменили — ответ другой",
    async () => {
      ws.file(
        "job.py",
        `import shutil
from openpyxl import Workbook, load_workbook
from docs_kit import insert_row
wb = Workbook(); ws = wb.active; ws.title = "Data"
for i in range(1, 4): ws.append([i])
ws["A5"] = "=SUM(A1:A3)"
ws.sheet_state = "visible"
wb.save("a.xlsx"); shutil.copy("a.xlsx", "b.xlsx")
wb = load_workbook("b.xlsx"); insert_row(wb["Data"], 4); wb["Data"]["A4"] = 9; wb.save("b.xlsx")`,
      );
      const made = await ws.run("bash", { command: "docpy job.py && docpy -m docs_kit diff a.xlsx b.xlsx" });
      expect(made.content).toContain("exit=0");
      expect(made.content).toContain("Check Data!");
      expect(made.content).not.toMatch(CYRILLIC);
      const read = async () => (await ws.run("read_file", { path: "b.xlsx" })).content;
      const english = await read();
      expect(english).toContain("Sheet “Data”");
      expect(english).toContain("value not saved");
      expect(english).not.toMatch(CYRILLIC);
      setLang("ru");
      expect(await read()).toContain("Лист «Data»");
    },
  );

  it.skipIf(defaultSandbox().kind !== "seatbelt")("запреты песочницы тоже понятны", async () => {
    const { content } = await ws.run("bash", { command: "echo x > ~/harness-lang-test" });
    expect(content).not.toMatch(CYRILLIC);
    expect(content).not.toContain("exit=0");
  });
});
