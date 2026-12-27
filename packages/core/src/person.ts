import { join } from "node:path";
import { Person } from "@harness/protocol";
import { fields, readConfig, updateConfig } from "./config-file.js";
import type { HistoryEntry } from "./store/store.js";

/**
 * Как обращаться к человеку (P7-02, D-109): имя или что угодно вместо него и «ты» или «вы». Человек
 * задаёт это сам на странице настроек; в чат приходит в снимке, а перемены — отдельным сообщением.
 */

export const PERSON_HEADER = "# Обращение к пользователю";
export const PERSON_UPDATE_HEADER = "[Обращение к пользователю изменилось]";

/** `config.json`: `{"person": {"name": "Капитан", "form": "formal"}}`; чего не понять, того нет. */
export function loadPerson(home: string): Person {
  const { name, form } = fields(readConfig(join(home, "config.json")).person);
  return tidy({
    name: typeof name === "string" ? name.slice(0, 60) : undefined,
    form: Person.shape.form.safeParse(form).data,
  });
}

/** Имя уходит модели внутри указаний: одной строкой и без кавычек, в которых оно там стоит. */
function tidy(p: Person): Person {
  const name = p.name?.replace(/[\p{C}\s«»]+/gu, " ").trim();
  return { ...(name ? { name } : {}), ...(p.form ? { form: p.form } : {}) };
}

export function savePerson(home: string, p: Person): void {
  const person = tidy(p);
  updateConfig(join(home, "config.json"), ({ person: _, ...rest }) => ({
    ...rest,
    ...(empty(person) ? {} : { person }),
  }));
}

const FORMS = {
  informal: "На «ты»: «посмотри», «твой файл».",
  formal: "На «вы»: «посмотрите», «ваш файл».",
};

function rules({ name, form }: Person): string {
  return [
    "Так пользователь попросил в настройках; это важнее записей в памяти.",
    ...(name
      ? [
          `- Называй его «${name}», слово в слово: это его имя или прозвище, а не задача. Когда здороваешься или обращаешься прямо, но не в каждом сообщении. Спросит, как его зовут, — ответь этим именем.`,
        ]
      : []),
    ...(form ? [`- ${FORMS[form]}`] : []),
    "Это только о твоих словах ему в чате. Письма, файлы и код пиши так, как нужно для дела.",
  ].join("\n");
}

const empty = (p: Person) => !p.name && !p.form;

export const renderPerson = (p: Person): string | null => (empty(p) ? null : `${PERSON_HEADER}\n${rules(p)}`);

export function renderPersonUpdate(known: Person, now: Person): string | null {
  if (known.name === now.name && known.form === now.form) return null;
  return `${PERSON_UPDATE_HEADER}\n${
    empty(now)
      ? "Пользователь убрал эту настройку: прежняя просьба об имени, «ты» и «вы» больше не действует."
      : `Прежняя просьба больше не действует. ${rules(now)}`
  }`;
}

/** Что об обращении в этом чате уже сказано. */
export function knownPerson(entries: HistoryEntry[]): Person {
  let known: Person = {};
  for (const { item } of entries) if (item.type === "instructions" && item.person) known = item.person;
  return known;
}
