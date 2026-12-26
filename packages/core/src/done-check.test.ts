import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Item } from "@harness/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { call, FakeModel, makeTools, type Reply } from "./__tests__/fakes.js";
import { claimsDone, claimsNoNeed, wantedWork } from "./done-check.js";
import { NUDGE_TEXT } from "./nudges.js";
import { Runner, type RunnerOptions } from "./runner.js";
import { SessionStore } from "./store/store.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("слова ответа о сделанном (S-02)", () => {
  it.each([
    "Обновил адрес в opisanie.md: теперь Жибек Жолы 50.",
    "Готово! Адрес теперь новый.",
    "Готово. Я заменила улицу во всех файлах.",
    "**Адрес обновлён** в `opisanie.md`.",
    "Хорошо, исправил опечатку.",
    "Письмо сохранено в pismo.docx",
    "Вот что вышло:\n\n- Создал папку «Отчёты»",
    "1. Переименовал файлы.",
    "Done. Updated the address.",
    "I've updated the file.",
  ])("да: %s", (t) => expect(claimsDone(t)).toBe(true));

  it.each([
    "Адрес мастерской: Байзакова 221.",
    "Поставщик обновил цены в мае, поэтому смета выросла.",
    "Какой адрес поставить: старый или новый?",
    "Могу обновить адрес, если скажешь новый.",
    "В файле три раздела, последний про доставку.",
    "Заказ не оформлен: магазин отклонил карту. Файл order.txt не создан.",
    "Файл не был изменён, жду ответа.",
    "Когда готово, позвони гостям. К пятнице меню будет готово.",
    "```\nОбновил(адрес)\n```\nЭто пример кода.",
  ])("нет: %s", (t) => expect(claimsDone(t)).toBe(false));

  it.each([
    "Адрес уже указан как «Жибек Жолы 50» — менять нечего, файл актуален.",
    "Оба файла уже содержат актуальный адрес, изменения не требуются.",
    "В файле стоит новый адрес. Ничего менять не нужно, исправлять нечего.",
  ])("«уже верно»: %s", (t) => expect(claimsNoNeed(t)).toBe(true));

  it("обычный разговор — не «уже верно»", () => {
    for (const t of ["Менять ли адрес и в шапке?", "Мастерская уже открыта.", "Правки пришлю позже."])
      expect(claimsNoNeed(t)).toBe(false);
  });

  it("ответ на вопрос «дело или текст»", () => {
    for (const t of ["дело", " Дело.", "«дело»", "**дело**"]) expect(wantedWork(t)).toBe(true);
    for (const t of ["текст", "Текст: ответ уже дан", "деловой", "текст, а не дело", ""])
      expect(wantedWork(t)).toBe(false);
  });
});

describe("проверка «готово» в ходе", () => {
  const setup = (replies: Reply[], opts: Partial<RunnerOptions> & { mode?: "plan" } = {}) => {
    const { mode, ...extra } = opts;
    const cwd = mkdtempSync(join(tmpdir(), "harness-done-"));
    dirs.push(cwd);
    const store = new SessionStore({ path: ":memory:" });
    const model = new FakeModel(replies);
    const ok = { run: async () => ({ content: "ok" }) };
    const tools = makeTools({ bash: ok, read: ok });
    const runner = new Runner({ store, model, tools, systemPrompt: "s", checkDone: true, ...extra });
    runner.start();
    const thread = store.createThread({ cwd, model: "m", ...(mode ? { mode } : {}) });
    return {
      model,
      async turn(text: string) {
        runner.submit(thread.id, { text });
        await runner.idle();
        return store.history(thread.id).map((h) => h.item);
      },
    };
  };
  const kinds = (items: Item[]) => items.map((i) => (i.type === "nudge" ? i.kind : i.type));
  const lie = { text: "Обновил адрес в opisanie.md." };

  it("сказал «обновил», ничего не сделав: программа возвращает к работе, вопрос в чат не попадает", async () => {
    const s = setup([
      lie,
      { text: "дело" },
      { toolCalls: [call("bash", { command: "sed" })] },
      { text: "Обновил адрес, проверил." },
    ]);
    const h = await s.turn("Обнови адрес");
    expect(kinds(h)).toEqual(["userMessage", "agentMessage", "undone", "toolCall", "agentMessage"]);
    expect(s.model.requests).toHaveLength(4);
    const [first, check, again] = s.model.requests;
    // начало то же: кэш сервера не теряется; своего «обновил» модель в вопросе не видит
    expect(check?.messages.slice(0, -1)).toEqual(first?.messages.slice(0, -1));
    expect(check?.messages.at(-1)?.content).toMatch(/^Обнови адрес\n\n\[Служебно: пока не выполняй/);
    expect(JSON.stringify(check?.messages)).not.toContain("Обновил адрес");
    expect(check).toMatchObject({ toolChoice: "none", maxTokens: 8 });
    expect(again?.messages.at(-1)).toEqual({ role: "user", content: NUDGE_TEXT.undone });
    expect(JSON.stringify(again?.messages)).not.toContain("дело или текст");
  });

  it("человек ждал текста — ответ принят, лишнего в чате нет", async () => {
    const s = setup([{ text: "Исправил три ошибки: «Мы рады вас видеть»." }, { text: "текст" }]);
    expect(kinds(await s.turn("Исправь ошибки: «Мы рады вас видить»"))).toEqual([
      "userMessage",
      "agentMessage",
    ]);
    expect(s.model.requests).toHaveLength(2);
  });

  it("дело было — не спрашивает; неудачный вызов делом не считается", async () => {
    const ok = setup([{ toolCalls: [call("bash", { command: "sed" })] }, lie]);
    await ok.turn("Обнови адрес");
    expect(ok.model.requests).toHaveLength(2);
    const bad = setup([
      { toolCalls: [call("нет_такого", {})] },
      lie,
      { text: "дело" },
      { text: "Не вышло." },
    ]);
    expect(kinds(await bad.turn("Обнови адрес"))).toContain("undone");
  });

  it("«уже верно»: файл не открыт — вернуть к работе, открыт — поверить", async () => {
    const same = { text: "Адрес уже указан верно, менять нечего." };
    const blind = setup([same, { text: "дело" }, { toolCalls: [call("read", {})] }, same]);
    expect(kinds(await blind.turn("Обнови адрес"))).toEqual([
      "userMessage",
      "agentMessage",
      "undone",
      "toolCall",
      "agentMessage",
    ]);
    const seen = setup([{ toolCalls: [call("read", {})] }, same]);
    await seen.turn("Обнови адрес");
    expect(seen.model.requests).toHaveLength(2);
  });

  it("второй раз в том же ходе не спорит", async () => {
    const s = setup([lie, { text: "дело" }, lie, lie]);
    expect(kinds(await s.turn("Обнови адрес")).filter((k) => k === "undone")).toHaveLength(1);
    expect(s.model.requests).toHaveLength(3);
  });

  it("в режиме «план» и без настройки молчит", async () => {
    const plan = setup([lie], { mode: "plan" });
    await plan.turn("Обнови адрес");
    expect(plan.model.requests).toHaveLength(1);
    const off = setup([lie], { checkDone: false });
    await off.turn("Обнови адрес");
    expect(off.model.requests).toHaveLength(1);
  });
});
