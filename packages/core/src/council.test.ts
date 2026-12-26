import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelError } from "@harness/model";
import { afterEach, describe, expect, it } from "vitest";
import { call, FakeModel, makeTools, type Reply } from "./__tests__/fakes.js";
import { COUNCIL, councilReport } from "./council.js";
import { Runner, type RunnerOptions } from "./runner.js";
import { SkillStore } from "./skills.js";
import { SessionStore } from "./store/store.js";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "harness-council-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(replies: Reply[], opts: Partial<RunnerOptions> = {}) {
  const store = new SessionStore({ path: ":memory:" });
  const model = new FakeModel(replies);
  const errors: unknown[] = [];
  const tools = makeTools({ read: { run: async () => ({ content: "цена 4500" }) } });
  const runner = new Runner({
    store,
    model,
    tools,
    systemPrompt: "s",
    onError: (e) => errors.push(e),
    ...opts,
  });
  runner.start();
  const thread = store.createThread({ cwd: tmp(), model: "m" });
  const live: string[] = [];
  runner.onDelta((d) => d.kind === "toolOutput" && live.push(d.text));
  return {
    model,
    runner,
    thread,
    errors,
    live,
    items: () => store.history(thread.id).map((h) => h.item),
    turn: () => store.activeTurn(thread.id),
    async ask(text: string, council = true) {
      runner.submit(thread.id, { text, council });
      await runner.idle();
      return store.history(thread.id).map((h) => h.item);
    },
  };
}
const says = (items: ReturnType<ReturnType<typeof setup>["items"]>) =>
  items.flatMap((i) => (i.type === "agentMessage" ? [i.text] : []));

describe("«Консилиум» (S-04)", () => {
  it("после работы с данными — ещё два ответа с того же места и один итог", async () => {
    const s = setup([
      { toolCalls: [call("read")] },
      { text: "первый" },
      { text: "второй" },
      { text: "третий" },
      { text: "итог" },
    ]);
    const items = await s.ask("Сколько выйдет?");
    expect(says(items)).toEqual(["первый", "итог"]);
    const council = items.find((i) => i.type === "toolCall" && i.tool === COUNCIL);
    expect(council).toMatchObject({ status: "completed", metadata: { answers: 3 } });
    expect(s.live).toEqual(["Пишу ответ 2 из 3\n", "Пишу ответ 3 из 3\n"]);
    const [, first, second, third, last] = s.model.requests;
    // оба ответа видят прочитанное и общее начало (кэш), но не видят первый ответ и друг друга
    for (const r of [second, third]) {
      expect(r?.messages.slice(0, -1)).toEqual(first?.messages);
      expect(r?.tools).toEqual(first?.tools);
      expect(r?.toolChoice).toBe("none");
      expect(JSON.stringify(r?.messages)).toContain("цена 4500");
      expect(JSON.stringify(r?.messages)).not.toMatch(/первый|второй/);
    }
    expect(second?.messages.at(-1)).not.toEqual(third?.messages.at(-1));
    const end = JSON.stringify(last?.messages.slice(-2));
    for (const t of ["первый", "второй", "третий", "один окончательный ответ"]) expect(end).toContain(t);
  });

  it("действует на одно сообщение", async () => {
    const s = setup([{ text: "а" }, { text: "б" }, { text: "в" }, { text: "итог" }, { text: "обычный" }]);
    await s.ask("раз");
    expect(says(await s.ask("два", false))).toEqual(["а", "итог", "обычный"]);
    expect(s.model.requests).toHaveLength(5);
  });

  it("ответы не получились — остаётся первый, ход не падает", async () => {
    const bad = { error: new ModelError("http", "500") };
    const s = setup([{ text: "первый" }, bad, bad]);
    expect(says(await s.ask("вопрос"))).toEqual(["первый"]);
    expect(s.items().at(-1)).toMatchObject({ type: "toolCall", status: "failed" });
    expect(s.errors).toHaveLength(1);
  });

  it("второй ответ есть, третий сорвался — итог по двум", async () => {
    const s = setup([
      { text: "первый" },
      { text: "второй" },
      { error: new ModelError("http", "500") },
      { text: "итог" },
    ]);
    expect(says(await s.ask("вопрос"))).toEqual(["первый", "итог"]);
  });

  it("остановка посреди консилиума закрывает и вызов, и ход", async () => {
    const s = setup([{ text: "первый" }, { hang: true }]);
    s.runner.submit(s.thread.id, { text: "вопрос", council: true });
    while (s.model.requests.length < 2) await new Promise((r) => setTimeout(r, 2));
    s.runner.interrupt(s.thread.id);
    await s.runner.idle();
    expect(s.items().at(-1)).toMatchObject({ type: "toolCall", tool: COUNCIL, status: "failed" });
    expect(s.turn()).toBeUndefined();
  });

  it("по заголовкам отчёта окно показывает одни ответы", () => {
    expect(councilReport(["а", "б"])).toMatch(
      /^[^\n]+\n\n### Ответ 2\nа\n\n### Ответ 3\nб\n\n### Что сделать\n/,
    );
  });

  it("итог не теряет просьбу о виде ответа и не пересчитывает всё вслух", () => {
    // замер S-05: верное число нашлось, а «последней строкой напиши…» пропало; в другом чате ответ оборвался
    const text = councilReport(["а"]);
    for (const t of ["формат, последнюю строку", "сошедшееся не пересчитывай"]) expect(text).toContain(t);
  });

  it("кнопка включается отдельно и хранится рядом с навыками", () => {
    const config = join(tmp(), "config.json");
    const open = () => new SkillStore({ dir: tmp(), config });
    expect(open().council).toBe(false);
    open().council = true;
    expect(open().council).toBe(true);
    expect(JSON.parse(readFileSync(config, "utf8"))).toEqual({ skills: { council: true } });
  });
});
