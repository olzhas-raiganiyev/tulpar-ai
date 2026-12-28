import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FakeModel } from "./__tests__/fakes.js";
import { newId } from "./ids.js";
import { DEFAULT_LEARN, Learner } from "./learn.js";
import { closest } from "./learn-words.js";
import { MemoryStore } from "./memory.js";
import { SessionStore } from "./store/store.js";

let home: string;
let store: SessionStore;
let memory: MemoryStore;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "harness-order-"));
  store = new SessionStore({ path: ":memory:" });
  memory = new MemoryStore({ dir: join(home, "memory") }, store);
});
afterEach(() => {
  store.close();
  rmSync(home, { recursive: true, force: true });
});

const chat = (texts: string[]) => {
  const { id } = store.createThread({ cwd: home, model: "fake", title: "чат" });
  for (const text of texts) {
    const { turnId } = store.enqueue(id, { text, mode: "queue" });
    store.startTurn(turnId);
    store.consumeInbox(turnId, 1);
    store.recordItem(
      {
        id: newId("itm"),
        threadId: id,
        turnId,
        createdAt: new Date().toISOString(),
        type: "agentMessage",
        text: "Готово.",
      },
      1,
    );
    store.finishTurn(turnId, "completed");
  }
  return id;
};
const learner = (texts: string[]) => {
  const model = new FakeModel(texts.map((text) => ({ text })));
  return { model, l: new Learner({ ...DEFAULT_LEARN, store, client: model, memory, model: () => "fake" }) };
};
const plan = (facts: Array<{ text: string; replaces?: string }>) =>
  JSON.stringify({
    messages: facts.map((f, i) => ({ n: i + 1, facts: [{ about: "memory", ...f }] })),
    skill: null,
  });
const remembered = () => memory.readAll().flatMap((f) => f.entries);

const WAS = "Склад на Рыскулова 57, приём с 9 до 18, на складе отвечает Тимур";
const NOW = "Склад на Сейфуллина 12, приём с 9 до 18, на складе отвечает Сауле";
const NEWS = ["Обнови памятку: склад переехал на Сейфуллина 12.", "И отвечает там теперь Сауле."];

it("вторая поправка к той же записи меняет её новый текст, а не ложится рядом", async () => {
  memory.apply({ action: "add", target: "memory", text: WAS }, {});
  const { l, model } = learner([
    plan([
      { text: "Склад переехал на Сейфуллина 12", replaces: "M1" },
      { text: "На складе на Сейфуллина 12 отвечает Сауле" },
    ]),
    NOW.replace("Сауле", "Тимур"),
    NOW,
  ]);
  await l.review(chat(NEWS));
  expect(model.requests[2]?.messages[1]?.content).toContain(NOW.replace("Сауле", "Тимур"));
  expect(remembered()).toEqual([NOW]);
});

it("одна запись поглотила другую: слияние видит оба сообщения", async () => {
  memory.apply({ action: "add", target: "memory", text: WAS }, {});
  const { l, model } = learner([
    plan([
      { text: "Склад на Сейфуллина 12", replaces: "M1" },
      { text: "На складе на Сейфуллина 12 отвечает Сауле" },
    ]),
    NOW,
  ]);
  await l.review(chat(NEWS));
  for (const said of NEWS) expect(model.requests[1]?.messages[1]?.content).toContain(said);
  expect(remembered()).toEqual([NOW]);
});

it("запись с числом относится к сообщению, где это число названо", () => {
  const said = [
    "Посчитай, сколько заказов не дотянули до минимума для доставки.",
    "Минимум уже 20 000, пересчитай.",
  ];
  expect(closest("Минимальная сумма заказа для доставки — 20 000 тенге", said, 1)).toBe(1);
  expect(closest("Приём с 9 до 18", ["Приём с 9 до 18.", "Спасибо."], 1)).toBe(0);
});
