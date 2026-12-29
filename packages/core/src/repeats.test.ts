import type { Item } from "@harness/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { call, FakeModel, makeTools, type Reply } from "./__tests__/fakes.js";
import { REPEATS_NOTE, REPEATS_STOP_NOTE, Repeats } from "./repeats.js";
import { Runner } from "./runner.js";
import { SessionStore } from "./store/store.js";

type ToolCallItem = Extract<Item, { type: "toolCall" }>;
const done = (tool: string, args: object, content: string): ToolCallItem => ({
  id: "i",
  threadId: "t",
  turnId: "u",
  createdAt: "2026-12-29T00:00:00.000Z",
  type: "toolCall",
  callId: "c",
  tool,
  arguments: JSON.stringify(args),
  status: "completed",
  content,
});
const tests = (ms: string) =>
  done("bash", { command: "node --test" }, `✔ pass (${ms}ms)\nℹ duration_ms ${ms}`);

describe("одинаковые вызовы подряд (BUG-070)", () => {
  it("время в выводе разное, а результат тот же", () => {
    const r = new Repeats();
    expect(["55.88", "56.1", "7"].map((ms) => r.add(tests(ms)))).toEqual([1, 2, 3]);
    expect(r.add(done("bash", { command: "node --test" }, "✖ fail 1"))).toBe(1);
  });

  it("правка между запусками — работа движется; круг из двух вызовов — нет", () => {
    const r = new Repeats();
    for (let i = 0; i < 6; i++) {
      expect(r.add(tests("5"))).toBeLessThan(2);
      r.add(done("edit_file", { path: "a.ts", n: i }, "Исправлено"));
    }
    const loop = new Repeats();
    const n = [1, 2, 3, 4].map(() => [
      loop.add(done("read_file", { path: "a" }, "А")),
      loop.add(done("read_file", { path: "b" }, "Б")),
    ]);
    expect(n.at(-1)).toEqual([3, 4]);
  });

  it("ждать сборку и нажимать кнопку можно сколько угодно", () => {
    const r = new Repeats();
    for (let i = 0; i < 9; i++) {
      expect(r.add(done("bash", { command: "sleep 20; tail log" }, "идёт"))).toBe(0);
      expect(r.add(done("browser", { action: "click", ref: 3 }, "Нажато"))).toBe(0);
    }
    expect(r.add(done("browser", { action: "read" }, "Страница"))).toBe(1);
    expect(r.add(done("browser", { action: "read" }, "Страница"))).toBe(2);
  });
});

describe("ход с повторами", () => {
  let store: SessionStore;
  afterEach(() => store.close());
  const run = async (script: (i: number, none: boolean) => Reply) => {
    store = new SessionStore({ path: ":memory:" });
    const model = new FakeModel((req, i) => script(i, req.toolChoice === "none"));
    const tools = makeTools({ check: { run: async () => ({ content: "3 из 3" }) } });
    const runner = new Runner({ store, model, tools, systemPrompt: "SYS" });
    runner.start();
    const thread = store.createThread({ cwd: "/work", model: "fake" });
    runner.submit(thread.id, { text: "Почини тесты" });
    await runner.idle();
    return { model, runner, thread, items: () => store.history(thread.id).map((h) => h.item) };
  };

  it("после третьего — заметка, после пятого — ответ без инструментов, ход закончен сам", async () => {
    const s = await run((_i, none) =>
      none ? { text: "Тесты уже проходят" } : { toolCalls: [call("check", {})] },
    );
    expect(s.items().filter((i) => i.type === "toolCall")).toHaveLength(5);
    const last = s.model.requests.map((r) => r.messages.at(-1)?.content);
    expect(last[2]).not.toBe(REPEATS_NOTE);
    expect(last[3]).toBe(REPEATS_NOTE);
    expect(last[5]).toBe(REPEATS_STOP_NOTE);
    expect(s.model.requests).toHaveLength(6);
    expect(s.items().at(-1)).toMatchObject({ type: "agentMessage", text: "Тесты уже проходят" });
    const turn = store.listTurns(s.thread.id)[0];
    expect(turn?.status).toBe("completed");
  });

  it("следующее сообщение снова работает с инструментами", async () => {
    const s = await run((i, none) =>
      none ? { text: "Готово" } : i < 6 ? { toolCalls: [call("check", {})] } : { text: "Ок" },
    );
    const next = s.runner.submit(s.thread.id, { text: "Ещё раз" });
    // это не «закончились шаги»: кнопка «Продолжить» здесь ни к чему
    expect(store.limitBefore(next.turnId)).toBeFalsy();
    await s.runner.idle();
    expect(s.model.requests.at(-1)?.toolChoice).toBe("auto");
  });
});

it("заметки ведут дальше, а не только запрещают повтор (BUG-076)", () => {
  expect(REPEATS_NOTE).toContain("внеси правку");
  expect(REPEATS_STOP_NOTE).toContain("чего не сделано");
});
