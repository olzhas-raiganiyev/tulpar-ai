import type { ClientResult } from "@harness/protocol";
import { tr } from "./texts/index.js";

/** Модель страницы «Навыки» (S-01) — без React. */

export type SkillView = ClientResult<"skills/list">["skills"][number];

/**
 * Встроенные навыки словами для человека: описание в самом навыке написано для модели.
 * Порядок здесь — порядок на странице.
 */
export const BUILTIN: Record<string, { title: string; about: string; documents?: true }> = {
  docx: builtin("docx", true),
  xlsx: builtin("xlsx", true),
  pptx: builtin("pptx", true),
  pdf: builtin("pdf", true),
  research: builtin("research"),
  verify: builtin("verify"),
  debugging: builtin("debugging"),
  grilling: builtin("grilling"),
  planning: builtin("planning"),
  tdd: builtin("tdd"),
  "code-review": builtin("code-review"),
};
function builtin(name: keyof typeof tr.skills.builtin, documents?: true) {
  return {
    get title() {
      return tr.skills.builtin[name].title;
    },
    get about() {
      return tr.skills.builtin[name].about;
    },
    ...(documents ? { documents } : {}),
  };
}

export const skillTitle = (s: SkillView): { title: string; about: string } =>
  (s.source === "builtin" && BUILTIN[s.name]) || { title: s.name, about: s.description };

/** «Взял навык «Исследование»» — по записке, с которой навык пришёл в чат. */
export function hintTitle(text: string): string {
  // не надпись: записку пишет ядро
  const name = /(?:из навыка|from the skill) ([a-z0-9-]+)/.exec(text)?.[1] ?? "";
  return tr.skills.took(BUILTIN[name]?.title ?? name);
}

export interface SkillGroup {
  title: string;
  about?: string;
  skills: SkillView[];
  /** Здесь же выключатель «Консилиума» (S-04): это кнопка для человека, модель о ней не знает. */
  council?: true;
}

/** Документы, навыки по желанию, свои, проектные; пустых групп нет, кроме своих: там подсказка. */
export function skillGroups(skills: SkillView[]): SkillGroup[] {
  if (!skills.length) return [];
  const order = Object.keys(BUILTIN);
  const at = (s: SkillView) => (order.includes(s.name) ? order.indexOf(s.name) : order.length);
  const builtin = skills.filter((s) => s.source === "builtin").sort((a, b) => at(a) - at(b));
  const own = skills.filter((s) => s.source === "user");
  const groups: SkillGroup[] = [
    { title: tr.skills.documents, skills: builtin.filter((s) => BUILTIN[s.name]?.documents) },
    { title: tr.skills.optional, skills: builtin.filter((s) => !BUILTIN[s.name]?.documents), council: true },
    {
      title: tr.skills.own,
      ...(own.length ? {} : { about: tr.skills.ownEmpty }),
      skills: own,
    },
    { title: tr.skills.project, skills: skills.filter((s) => s.source === "project") },
  ];
  return groups.filter((g) => g.skills.length || g.about);
}
