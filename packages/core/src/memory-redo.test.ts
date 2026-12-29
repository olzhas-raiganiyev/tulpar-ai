import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RpcClient } from "@harness/protocol";
import { createToolHost, noSandbox } from "@harness/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { call, FakeModel, makeTools, type Reply } from "./__tests__/fakes.js";
import { memoryPair } from "./__tests__/rpc-pair.js";
import { openHarness } from "./harness.js";
import { MEMORY, MemoryStore } from "./memory.js";
import { DEFAULT_NUDGES } from "./nudges.js";
import { Runner } from "./runner.js";
import { ApprovalBroker, RpcServer } from "./server/rpc-server.js";
import { SkillStore } from "./skills.js";
import { SessionStore } from "./store/store.js";

let root: string;
let dir: string;
let store: SessionStore;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "harness-redo-"));
  dir = join(root, "memory");
  store = new SessionStore({ path: ":memory:" });
});
afterEach(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});
const file = () => readFileSync(join(dir, "USER.md"), "utf8");

describe("вернуть отменённую запись (BUG-073)", () => {
  let m: MemoryStore;
  beforeEach(() => {
    m = new MemoryStore({ dir }, store);
  });
  const add = (text: string) => m.apply({ action: "add", target: "user", text }).change as number;
  const undone = (id: number) => store.isMemoryChangeUndone(id);

  it("отменить и вернуть можно сколько угодно раз", () => {
    const a = add("А");
    for (let i = 0; i < 3; i++) {
      m.undo(a);
      expect(existsSync(join(dir, "USER.md"))).toBe(false);
      expect(undone(a)).toBe(true);
      m.redo(a);
      expect(file()).toBe("- А\n");
      expect(undone(a)).toBe(false);
    }
    expect(() => m.redo(a)).toThrow("не отменена");
    expect(() => m.redo(77)).toThrow("нет правки");
    expect(m.log(1)[0]).toMatchObject({ action: "redo", source: "user", revertTo: a, entryAfter: "А" });
  });

  it("добавление, замена и удаление возвращаются, даже если память с тех пор изменилась", () => {
    const a = add("А");
    m.undo(a);
    add("Б");
    m.redo(a);
    expect(file()).toBe("- Б\n- А\n");
    const r = m.apply({ action: "replace", target: "user", old_text: "Б", text: "Б2" }).change as number;
    m.undo(r);
    add("В");
    m.redo(r);
    expect(file()).toBe("- Б2\n- А\n- В\n");
    const d = m.apply({ action: "remove", target: "user", old_text: "А" }).change as number;
    m.undo(d);
    add("Г");
    m.redo(d);
    expect(file()).toBe("- Б2\n- В\n- Г\n");
  });

  it("такая запись уже есть — отказ, файл цел", () => {
    const a = add("А");
    m.undo(a);
    add("Б");
    add("А");
    expect(() => m.redo(a)).toThrow("уже есть");
    expect(file()).toBe("- Б\n- А\n");
  });

  it("агент снова считает возвращённую запись принятой", () => {
    const a = add("А");
    m.undo(a);
    expect(m.rejected()).toEqual(["А"]);
    m.redo(a);
    expect(m.rejected()).toEqual([]);
  });

  it("откат к состоянию до возврата снова показывает правку отменённой", () => {
    const a = add("А");
    m.undo(a);
    const undo = m.log(1)[0]?.id as number;
    m.redo(a);
    add("Б");
    m.revertTo(undo);
    expect(existsSync(join(dir, "USER.md"))).toBe(false);
    expect(undone(a)).toBe(true);
    m.redo(a);
    expect(file()).toBe("- А\n");
    m.undo(a);
    expect(undone(a)).toBe(true);
  });

  it("навык: удалён отменой и возвращён; тронутый — отказ", () => {
    const s = new SkillStore({ dir: join(root, "skills") }, store);
    const made = s.manage(
      { action: "create", name: "tea", description: "Чай", content: "# Шаги\n1. вода" },
      root,
    );
    const id = made.change as number;
    s.undo(id);
    expect(existsSync(join(root, "skills", "tea"))).toBe(false);
    s.redo(id);
    expect(readFileSync(join(root, "skills", "tea", "SKILL.md"), "utf8")).toContain("1. вода");
    s.undo(id);
    s.manage({ action: "create", name: "tea", description: "Другой чай", content: "# Шаги\n1. лист" }, root);
    expect(() => s.redo(id)).toThrow("потом изменили");
  });

  it("метод memory/redo", async () => {
    const h = await openHarness({
      baseUrl: "http://127.0.0.1:9/v1",
      dbPath: ":memory:",
      model: "fake",
      client: new FakeModel([{ text: "ок" }]),
      toolHost: createToolHost({ sandbox: noSandbox, fileWorker: false }),
      instructions: false,
      memory: { dir },
    });
    const server = new RpcServer(h, new ApprovalBroker());
    const pair = memoryPair();
    server.connect(pair.server);
    const client = new RpcClient(pair.client, { timeoutMs: 10_000 });
    const id = h.runner.memory?.apply({ action: "add", target: "user", text: "А" }).change as number;
    await client.request("memory/undo", { id });
    await client.request("memory/redo", { id });
    expect(file()).toBe("- А\n");
    const { entries } = await client.request("memory/log", {});
    expect(entries.map((e) => [e.action, e.undone, e.target])).toEqual([
      ["redo", false, id],
      ["undo", false, id],
      ["add", false, undefined],
    ]);
    await expect(client.request("memory/redo", { id })).rejects.toThrow("не отменена");
    await h.close();
  });
});

describe("после ответа агент записал в память (BUG-072)", () => {
  const run = async (script: Reply[]) => {
    const model = new FakeModel(script);
    const runner = new Runner({
      store,
      model,
      tools: makeTools({ look: { run: async () => ({ content: String(Math.random()) }) } }),
      systemPrompt: "SYS",
      memory: { dir },
      skills: { dir: join(root, "skills") },
      nudges: { ...DEFAULT_NUDGES, skillCalls: 1 },
    });
    runner.start();
    const thread = store.createThread({ cwd: "/work", model: "fake" });
    runner.submit(thread.id, { text: "Сколько нужно памяти?" });
    await runner.idle();
    return store.history(thread.id).filter((h) => h.item.type === "nudge").length;
  };
  const note = call(MEMORY, { action: "add", target: "user", text: "MacBook 48 ГБ" });

  it("проверка навыков не вклинивается между ответом и концом хода", async () => {
    const look = { toolCalls: [call("look")] };
    expect(await run([look, { text: "Нужно 48 ГБ", toolCalls: [note] }, { text: "Ок" }])).toBe(1);
  });
  it("запись без ответа — работа ещё идёт, проверка на месте", async () => {
    expect(await run([{ toolCalls: [call("look"), note] }, { text: "Ок" }])).toBe(1);
  });
});
