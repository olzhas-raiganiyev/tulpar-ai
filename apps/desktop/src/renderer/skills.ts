import type { ClientResult } from "@harness/protocol";

/** Модель страницы «Навыки» (S-01) — без React. */

export type SkillView = ClientResult<"skills/list">["skills"][number];

/**
 * Встроенные навыки словами для человека: описание в самом навыке написано для модели.
 * Порядок здесь — порядок на странице.
 */
export const BUILTIN: Record<string, { title: string; about: string; documents?: true }> = {
  docx: { title: "Word", about: "Письма, резюме, отчёты и договоры в .docx", documents: true },
  xlsx: { title: "Excel", about: "Таблицы, сметы и расчёты с формулами в .xlsx", documents: true },
  pptx: { title: "PowerPoint", about: "Слайды и заметки докладчика в .pptx", documents: true },
  pdf: { title: "PDF", about: "Создать, объединить, разделить, повернуть страницы", documents: true },
  research: {
    title: "Исследование",
    about: "Ищет по нескольким сайтам, сверяет их и пишет отчёт со ссылками. Нужен «Интернет»",
  },
  verify: {
    title: "Проверка себя",
    about: "Перед «готово» открывает результат и сверяет его с просьбой по пунктам",
  },
  debugging: {
    title: "Поиск причины ошибки",
    about: "Сначала повторяет сбой, потом чинит причину, а не место падения",
  },
  grilling: {
    title: "Вопросы до дела",
    about: "Расспрашивает об идее или плане, пока не останется неясного",
  },
  planning: { title: "План работы", about: "Большую работу сначала делит на шаги с проверкой каждого" },
  tdd: { title: "Сначала тест", about: "Код через тесты: тест, который падает, потом код" },
  "code-review": {
    title: "Проверка кода",
    about: "Ищет ошибки в изменениях перед коммитом, сам ничего не правит",
  },
};

export const skillTitle = (s: SkillView): { title: string; about: string } =>
  (s.source === "builtin" && BUILTIN[s.name]) || { title: s.name, about: s.description };

/** «Взял навык «Исследование»» — по записке, с которой навык пришёл в чат. */
export function hintTitle(text: string): string {
  const name = /из навыка ([a-z0-9-]+)/.exec(text)?.[1] ?? "";
  return `Взял навык «${BUILTIN[name]?.title ?? name}»`;
}

/** «Консилиум» (S-04) стоит среди навыков по желанию, но это кнопка для человека: модель о ней не знает. */
export const COUNCIL = {
  title: "Консилиум",
  about: "Кнопка у поля ввода для трудного вопроса: три ответа и один общий. Дольше в разы",
};

export interface SkillGroup {
  title: string;
  about?: string;
  skills: SkillView[];
  /** Здесь же выключатель «Консилиума». */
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
    { title: "Документы", skills: builtin.filter((s) => BUILTIN[s.name]?.documents) },
    { title: "По желанию", skills: builtin.filter((s) => !BUILTIN[s.name]?.documents), council: true },
    {
      title: "Твои",
      ...(own.length ? {} : { about: "Пока нет. Попроси агента: «сохрани этот порядок навыком»." }),
      skills: own,
    },
    { title: "Из папки проекта", skills: skills.filter((s) => s.source === "project") },
  ];
  return groups.filter((g) => g.skills.length || g.about);
}
