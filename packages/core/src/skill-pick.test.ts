import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelError } from "@harness/model";
import { afterEach, describe, expect, it } from "vitest";
import { call, FakeModel, makeTools, type Reply } from "./__tests__/fakes.js";
import { DEFAULT_NUDGES } from "./nudges.js";
import { Runner } from "./runner.js";
import { picked } from "./skill-pick.js";
import { type Skill, SkillStore, type SkillsOptions, withBuiltinSkills } from "./skills.js";
import { SessionStore } from "./store/store.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(replies: Reply[], use: Record<string, boolean>) {
  const home = mkdtempSync(join(tmpdir(), "harness-pick-"));
  dirs.push(home);
  const cwd = join(home, "ws");
  mkdirSync(cwd);
  const config = join(home, "config.json");
  writeFileSync(config, JSON.stringify({ skills: { use } }));
  const skills = withBuiltinSkills({ dir: join(home, "skills") }, { config }) as SkillsOptions;
  const store = new SessionStore({ path: ":memory:" });
  const model = new FakeModel(replies);
  const errors: unknown[] = [];
  const runner = new Runner({
    store,
    model,
    tools: makeTools({ read: { run: async () => ({ content: "ок" }) } }),
    systemPrompt: "s",
    skills,
    nudges: DEFAULT_NUDGES,
    onError: (e) => errors.push(e),
  });
  runner.start();
  const thread = store.createThread({ cwd, model: "m" });
  return {
    model,
    errors,
    skills: new SkillStore(skills),
    cwd,
    async ask(text: string) {
      runner.submit(thread.id, { text });
      await runner.idle();
      return store
        .history(thread.id)
        .flatMap(({ item }) => (item.type === "nudge" && item.kind === "skillHint" ? [item.text] : []));
    },
  };
}
const TASK = "Правда ли, что робуста вреднее арабики?";

describe("навык под сообщение выбирает программа (S-03)", () => {
  it("модель называет навык — его текст ложится за сообщением, дальше обычный шаг", async () => {
    const s = setup([{ text: "research" }, { text: "ответ" }], { research: true, tdd: true });
    const hints = await s.ask(TASK);
    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("из навыка research.");
    expect(hints[0]).toContain("## Procedure");
    // замер S-05: без этих слов модель в 5 чатах из 28 открывала навык второй раз
    expect(hints[0]).toContain("открывать его через skill_view не нужно");
    expect(hints[0]).toContain(`Задача: «${TASK}»`);
    const [question, step] = s.model.requests;
    // спрашивает тем же началом запроса (кэш) и только о включённых по желанию
    const text = JSON.stringify(question?.messages.at(-1));
    expect(text).toMatch(/- research — .*- tdd — /);
    expect(text).not.toMatch(/- docx|- planning/);
    expect(question).toMatchObject({ toolChoice: "none", maxTokens: 12, temperature: 0 });
    expect(step?.messages.slice(0, 2)).toEqual(question?.messages.slice(0, 2));
    expect(JSON.stringify(step?.messages.at(-1))).toContain("из навыка research.");
  });

  it("«нет» — без навыка; тот же навык второй раз в чате не предлагается", async () => {
    const s = setup([{ text: "нет" }, { text: "а" }, { text: "Research." }, { text: "б" }, { text: "в" }], {
      research: true,
    });
    expect(await s.ask("Сколько будет семь на восемь?")).toEqual([]);
    expect(await s.ask(TASK)).toHaveLength(1);
    expect(await s.ask("А теперь то же про чай")).toHaveLength(1);
    expect(s.model.requests).toHaveLength(5);
  });

  it("включены только документы или сообщение из двух слов — лишнего вопроса нет", async () => {
    const off = setup([{ text: "а" }], {});
    await off.ask(TASK);
    expect(off.model.requests).toHaveLength(1);
    const short = setup([{ text: "а" }], { research: true });
    await short.ask("Спасибо, продолжай");
    expect(short.model.requests).toHaveLength(1);
  });

  it("модель уже открыла навык сама — больше о нём не спрашиваем", async () => {
    const view = call("skill_view", { name: "research" });
    const s = setup([{ text: "нет" }, { toolCalls: [view] }, { text: "а" }, { text: "б" }], {
      research: true,
    });
    await s.ask(TASK);
    await s.ask("А что с чаем и какао?");
    expect(s.model.requests).toHaveLength(4);
  });

  it("вопрос не удался — ход идёт без навыка", async () => {
    const s = setup([{ error: new ModelError("http", "500") }, { text: "ответ" }], { research: true });
    expect(await s.ask(TASK)).toEqual([]);
    expect(s.errors).toHaveLength(1);
  });

  it("понимает имя в любом виде, а два имени — это не выбор", () => {
    const from = [{ name: "code-review" }, { name: "tdd" }] as Skill[];
    expect(picked("**Code-Review**.", from)?.name).toBe("code-review");
    expect(picked("нет", from)).toBeUndefined();
    expect(picked("tdd или code-review", from)).toBeUndefined();
    expect(picked("review", from)).toBeUndefined();
  });
});
