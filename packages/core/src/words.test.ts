import type { ChatMessage } from "@harness/model";
import { ModelError } from "@harness/model";
import { afterEach, describe, expect, it } from "vitest";
import { call, FakeModel, makeTools, type Reply } from "./__tests__/fakes.js";
import type { Models } from "./models.js";
import { Runner, type RunnerOptions } from "./runner.js";
import { SessionStore } from "./store/store.js";
import { brokenWords, fixWords, wordsQuestion } from "./words.js";

const chat: ChatMessage[] = [{ role: "user", content: "Расскажи" }];

describe("испорченные слова в ответе (BUG-066)", () => {
  it.each([
    ["Книга «Чудotron» хороша.", ["Чудotron"]],
    ["Не храни у плиты илиWindow, и точка.", ["илиWindow"]],
    ["Не ставь роутер за电视 - лучше выше.", ["за电视"]],
    ["Серпантин,海拔 2511 м, красивый вид.", ["海拔"]],
    ["Кухня **Улы Тау** (казakhская/русская)", ["казakhская"]],
    ["Завтрак на_prosпекте Абая", ["на_prosпекте"]],
    ["- **Сезон:**取决于 времени года", ["取决于"]],
    ["Лучше сone-way клапаном, это правда", ["сone-way"]],
  ])("находит: %s", (text, words) => {
    expect(brokenWords(text, chat)).toEqual(words);
  });

  it.each([
    "Docker, iPhone, Wi-Fi и App Store — это нормально, как и budget-friendly вариант.",
    "Wi-Fi-роутер, HTML-код, 3D-модель, IT-отдел и zip-архив в одном предложении.",
    "Пришли SMSку, обнови iPhoneы и спроси в Telegramе у ITшников.",
    "Слово «寿司» читается как «суши», а Токио (東京) — столица.",
    "Запусти `npm run сборкаProd` и открой [отчёт](https://x.kz/отчётFinal).",
    "Вот так:\n```\nconst имяUser = 1\n```\nгде имя — это имя человека.",
    "Сохранено в отчётFinal.xlsx, как и просили.",
    "The word казakhская is a typo in this mostly English answer.",
  ])("не трогает: %s", (text) => {
    expect(brokenWords(text, chat)).toEqual([]);
  });

  it("разговор о языке: иероглифы на месте", () => {
    const text = "Привет будет 你好 и читается «нихао».";
    expect(brokenWords(text, chat)).toEqual(["你好"]);
    expect(brokenWords(text, [{ role: "user", content: "Как по-китайски привет?" }])).toEqual([]);
  });

  it("что уже было в чате — не ошибка: имя папки, ник", () => {
    const text = "Папка МояWork готова, её видно всем.";
    expect(brokenWords(text, chat)).toEqual(["МояWork"]);
    expect(brokenWords(text, [{ role: "user", content: "Создай папку МояWork" }])).toEqual([]);
  });

  it("меняются только названные слова, код и остальной текст — нет", () => {
    const text = "**За电视** не ставь, илиWindow. Код: `илиWindow`. За电视 жарко.";
    const words = brokenWords(text, chat);
    expect(words).toEqual(["За电视", "илиWindow"]);
    expect(fixWords(text, words, "1. За телевизор\n2. «или окно»\n3. шифр")).toBe(
      "**За телевизор** не ставь, или окно. Код: `илиWindow`. За телевизор жарко.",
    );
  });

  it("слово прилипло к точке или запятой — встаёт отдельно, после точки с большой буквы", () => {
    const text = "Люди лучшие.书中 есть место, можно закрыть,直到 нужно.";
    const words = brokenWords(text, chat);
    expect(words).toEqual(["书中", "直到"]);
    expect(fixWords(text, words, "1. в книге\n2. 直到 => пока")).toBe(
      "Люди лучшие. В книге есть место, можно закрыть, пока нужно.",
    );
  });

  it.each([
    ["иwindowsill", "подоконника", "и подоконника"],
    ["сone-way", "one-way", "с one-way"],
    ["за电视", "за телевизором", "за телевизором"],
    ["изolируй", "изолируй", "изолируй"],
    ["Apple声称", "Apple утверждает", "Apple утверждает"],
    ["ноrepeater", "ноrepeater → но репитер", "но репитер"],
    ["C系列", "вот C-серия", "C-серия"],
    ["граждан大多数", "большинства", "граждан большинства"],
    ["контейнерozernym", "контейнерным", "контейнерным"],
    ["интересноstory", "рассказ", "интересноstory"],
    ["Конheim", "Гамлет", "Конheim"],
    ["Трiller", "Триллер", "Триллер"],
    ["Иdifferentные", "Разные", "И разные"],
  ])("союз или предлог не теряется: %s", (word, reply, want) => {
    const text = `Там вот ${word} и дальше.`;
    expect(fixWords(text, brokenWords(text, chat), `1. ${reply}`)).toBe(`Там вот ${want} и дальше.`);
  });

  it.each([
    "1. 尝试地方ыe",
    "1. за телевизор, потому что там он будет греться и ловить хуже",
    "1. за 2 телевизора",
    "1. за телевизор (по смыслу)",
    "1. за что? Нет",
    "1.",
    "5. за телевизор",
    "за телевизор",
  ])("сомнительная замена не подставляется: %s", (reply) => {
    expect(fixWords("Не ставь за电视 его.", ["за电视"], reply)).toBe("Не ставь за电视 его.");
  });

  it("вопрос продолжает тот же чат: начало сервер возьмёт из кэша", () => {
    const q = wordsQuestion(chat, "ответ", ["за电视"]);
    expect(q.slice(0, 2)).toEqual([...chat, { role: "assistant", content: "ответ" }]);
    expect(q[2]?.content).toContain("за电视");
  });
});

const stores: SessionStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

function setup(replies: Reply[], opts: Partial<RunnerOptions> = {}) {
  const store = new SessionStore({ path: ":memory:" });
  stores.push(store);
  const model = new FakeModel(replies);
  const errors: unknown[] = [];
  const now = {
    key: "m",
    window: null,
    efforts: [],
    maxTokens: 100,
    temperature: { plain: 0.3, thinking: 0.6 },
  };
  const runner = new Runner({
    store,
    model,
    tools: makeTools({ read: { run: async () => ({ content: "ок" }) } }),
    systemPrompt: "s",
    reasoningEffort: "none",
    models: { resolve: async () => now } as unknown as Models,
    onError: (e) => errors.push(e),
    ...opts,
  });
  runner.start();
  const thread = store.createThread({ cwd: "/tmp", model: "m" });
  return {
    model,
    errors,
    async ask(text: string, council = false) {
      runner.submit(thread.id, { text, council });
      await runner.idle();
      return store
        .history(thread.id)
        .flatMap(({ item }) => (item.type === "agentMessage" ? [item.text] : []));
    },
  };
}

describe("ход с испорченным словом", () => {
  it("в чат ложится исправленный ответ, вопрос о словах — короткий и без рассуждений", async () => {
    const s = setup([{ text: "Не ставь его за电视, там жарко." }, { text: "1. за телевизор" }]);
    expect(await s.ask("Куда роутер?")).toEqual(["Не ставь его за телевизор, там жарко."]);
    expect(s.model.requests).toHaveLength(2);
    expect(s.model.requests[1]).toMatchObject({ temperature: 0, reasoningEffort: "none", maxTokens: 300 });
  });

  it("чистый ответ и шаг с инструментом — без лишнего запроса", async () => {
    const s = setup([
      { text: "Читаю илиWindow", toolCalls: [call("read")] },
      { text: "Готово, Docker стоит." },
    ]);
    expect((await s.ask("Прочитай")).at(-1)).toBe("Готово, Docker стоит.");
    expect(s.model.requests).toHaveLength(2);
  });

  it("правка не удалась — остаётся первый ответ, ход не падает", async () => {
    const s = setup([{ text: "Не ставь за电视 его." }, { error: new ModelError("protocol", "сбой") }]);
    expect(await s.ask("Куда?")).toEqual(["Не ставь за电视 его."]);
    expect(s.errors).toHaveLength(1);
  });

  it("температура из профиля: своя без рассуждений и с ними; черновики «Консилиума» — без неё", async () => {
    const plain = setup([{ text: "Раз" }, { text: "Два" }, { text: "Три" }, { text: "Итог" }]);
    await plain.ask("Сколько?", true);
    expect(plain.model.requests.map((r) => r.temperature)).toEqual([0.3, undefined, undefined, 0.3]);
    const thinking = setup([{ text: "Раз" }], { reasoningEffort: "low" });
    await thinking.ask("Сколько?");
    expect(thinking.model.requests[0]?.temperature).toBe(0.6);
  });
});
