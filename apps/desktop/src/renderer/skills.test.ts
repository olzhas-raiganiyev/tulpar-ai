import { describe, expect, it } from "vitest";
import { BUILTIN, hintTitle, type SkillView, skillGroups, skillTitle } from "./skills.js";
import { emptyView, type ThreadView } from "./state.js";
import { buildTimeline } from "./timeline.js";

const skill = (name: string, source: SkillView["source"] = "builtin", on = true): SkillView => ({
  name,
  description: `для модели: ${name}`,
  source,
  path: `/s/${name}/SKILL.md`,
  body: "Тело",
  on,
});

describe("страница «Навыки» (S-01)", () => {
  it("у каждого встроенного навыка есть название и пояснение для человека", () => {
    const files = Object.keys(import.meta.glob("../../../../packages/core/skills/*/SKILL.md"));
    expect(Object.keys(BUILTIN).sort()).toEqual(files.map((f) => f.split("/").at(-2)).sort());
  });

  it("документы первыми, остальные встроенные по желанию, порядок не зависит от ответа демона", () => {
    const groups = skillGroups([
      skill("verify", "builtin", false),
      skill("research", "builtin", false),
      skill("xlsx"),
      skill("docx"),
      skill("team", "project"),
      skill("mine", "user"),
    ]);
    expect(groups.map((g) => [g.title, g.skills.map((s) => s.name)])).toEqual([
      ["Документы", ["docx", "xlsx"]],
      ["По желанию", ["research", "verify"]],
      ["Твои", ["mine"]],
      ["Из папки проекта", ["team"]],
    ]);
    expect(groups.every((g) => !g.about)).toBe(true);
  });

  it("своих навыков нет — вместо пустоты подсказка; навыки выключены совсем — пусто", () => {
    const own = skillGroups([skill("docx")]).find((g) => g.title === "Твои");
    expect(own).toMatchObject({ skills: [], about: expect.stringContaining("сохрани этот порядок навыком") });
    expect(skillGroups([])).toEqual([]);
  });

  it("свой навык с именем встроенного показан своими словами", () => {
    expect(skillTitle(skill("docx")).title).toBe("Word");
    expect(skillTitle(skill("docx", "user"))).toEqual({ title: "docx", about: "для модели: docx" });
  });

  it("навык взяла программа — в чате это видно; остальные служебные записки скрыты", () => {
    const base = { threadId: "t", turnId: "u", createdAt: "2026-12-27T00:00:00.000Z" };
    const nudge = (id: string, kind: "skillHint" | "memory", text: string) => ({
      item: { ...base, id, type: "nudge" as const, kind, text },
      done: true,
      output: "",
    });
    const text = "[Служебно: вот он из навыка research. Выполни.]";
    const view = {
      ...emptyView({
        id: "t",
        title: "",
        cwd: "/x",
        model: "m",
        createdAt: "",
        updatedAt: "",
        archived: false,
      }),
      order: ["a", "b"],
      items: { a: nudge("a", "memory", "проверка памяти"), b: nudge("b", "skillHint", text) },
    } as unknown as ThreadView;
    expect(buildTimeline(view)).toMatchObject([{ type: "work", entries: [{ kind: "context", id: "b" }] }]);
    expect(hintTitle(text)).toBe("Взял навык «Исследование»");
    expect(hintTitle("порядок из навыка close-month. Иди")).toBe("Взял навык «close-month»");
  });
});
