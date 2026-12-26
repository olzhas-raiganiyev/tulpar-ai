import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { builtinSkillsDir, renderSkills, renderSkillsUpdate, SkillStore, skillRefs } from "./skills.js";

let root: string;
let config: string;
const put = (base: string, name: string, description = `навык ${name}`) => {
  mkdirSync(join(root, base, name), { recursive: true });
  writeFileSync(
    join(root, base, name, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\nТело ${name}\n`,
  );
};
const open = (on?: string[]) =>
  new SkillStore({ dir: join(root, "own"), builtin: join(root, "builtin"), config, ...(on ? { on } : {}) });
const names = (s: SkillStore) => s.list(root).map((x) => x.name);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "harness-switch-"));
  config = join(root, "config.json");
  for (const n of ["docx", "research"]) put("builtin", n);
  put("own", "mine");
  put(".harness/skills", "team");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("выключатели навыков (S-01)", () => {
  it("сразу включены документы, свои и проектные; остальные встроенные ждут человека", () => {
    expect(names(open())).toEqual(["docx", "mine", "team"]);
    expect(
      open()
        .all(root)
        .map((s) => [s.name, s.on]),
    ).toEqual([
      ["docx", true],
      ["mine", true],
      ["research", false],
      ["team", true],
    ]);
    expect(names(open(["research"]))).toContain("research");
  });

  it("выбор сохраняется рядом с остальными настройками и переживает перезапуск", () => {
    writeFileSync(config, JSON.stringify({ baseUrl: "http://x", skills: { enabled: true } }));
    const s = open();
    s.setOn("research", true, root);
    s.setOn("docx", false, root);
    s.setOn("team", false, root);
    expect(names(s)).toEqual(["mine", "research"]);
    expect(names(open())).toEqual(["mine", "research"]);
    expect(JSON.parse(readFileSync(config, "utf8"))).toEqual({
      baseUrl: "http://x",
      skills: { enabled: true, use: { research: true, docx: false, team: false } },
    });
    s.setOn("docx", true, root);
    expect(names(s)).toContain("docx");
  });

  it("битый config.json не затирается, а навыка с чужим именем нет", () => {
    writeFileSync(config, "{ permission: ");
    expect(names(open())).toEqual(["docx", "mine", "team"]);
    expect(() => open().setOn("research", true, root)).toThrow("повреждён");
    expect(readFileSync(config, "utf8")).toBe("{ permission: ");
    writeFileSync(config, "{}");
    expect(() => open().setOn("нет такого", true, root)).toThrow("нет");
  });

  it("выключенный модель открыть не может, а страница его текст видит", () => {
    const s = open();
    const r = s.view({ name: "research" }, root);
    expect(r).toMatchObject({ isError: true, content: expect.stringContaining("на странице «Навыки»") });
    const off = s.all(root).find((x) => x.name === "research");
    expect(off && s.body(off)).toBe("Тело research");
  });

  it("выключенный встроенный не мешает проектному с тем же именем, но агент его не заслоняет", () => {
    put(".harness/skills", "research", "как ищем в этой команде");
    expect(
      open()
        .all(root)
        .find((s) => s.name === "research"),
    ).toMatchObject({ source: "project", on: true });
    rmSync(join(root, ".harness"), { recursive: true });
    const r = open().manage({ action: "create", name: "research", description: "x", content: "y" }, root);
    expect(r).toMatchObject({ isError: true, content: expect.stringContaining("research-notes") });
  });

  it("в открытом чате: включили — строка навыка, выключили — «выключен», удалили — «удалён»", () => {
    const s = open();
    const before = skillRefs(s.list(root));
    s.setOn("research", true, root);
    s.setOn("docx", false, root);
    rmSync(join(root, "own", "mine"), { recursive: true });
    const all = s.all(root);
    const off = new Set(all.filter((x) => !x.on).map((x) => x.path));
    expect(renderSkillsUpdate(before, s.list(root), off)).toBe(
      "[Навыки обновились]\n- research: навык research\n- docx: выключен, больше не используй\n- mine: удалён, больше не используй",
    );
  });
});

describe("встроенные навыки по желанию (S-03)", () => {
  const optional = ["code-review", "debugging", "grilling", "planning", "research", "tdd", "verify"];

  it("все разбираются, короткие, с нужными разделами и выключены сразу", () => {
    const s = new SkillStore({ dir: join(root, "own"), builtin: builtinSkillsDir(), config, on: optional });
    const off = new SkillStore({ dir: join(root, "own"), builtin: builtinSkillsDir(), config });
    expect(off.all(root).flatMap((x) => (x.source === "builtin" && !x.on ? [x.name] : []))).toEqual(optional);
    for (const name of optional) {
      const r = s.view({ name }, root);
      expect(r.isError).toBe(false);
      for (const h of ["## When to Use", "## Procedure", "## Pitfalls", "## Verification"])
        expect(r.content).toContain(h);
      // длинные подробные навыки помогают хуже коротких
      expect(r.content.length).toBeLessThan(4_000);
    }
    expect(renderSkills(s.list(root))?.length).toBeLessThan(2_000);
  });
});
