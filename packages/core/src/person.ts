import { join } from "node:path";
import { both, inLang, Person, say } from "@harness/protocol";
import { fields, readConfig, updateConfig } from "./config-file.js";
import type { HistoryEntry } from "./store/store.js";

/**
 * Как обращаться к человеку (P7-02, D-109): имя или что угодно вместо него и «ты» или «вы». Человек
 * задаёт это сам на странице настроек; в чат приходит в снимке, а перемены — отдельным сообщением.
 */

export const PERSON_HEADER = both("# Обращение к пользователю", "# How to address the user");
export const PERSON_UPDATE_HEADER = both(
  "[Обращение к пользователю изменилось]",
  "[How to address the user has changed]",
);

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
  const name = p.name?.replace(/[\p{C}\s«»“”]+/gu, " ").trim();
  return { ...(name ? { name } : {}), ...(p.form ? { form: p.form } : {}) };
}

export function savePerson(home: string, p: Person): void {
  const person = tidy(p);
  updateConfig(join(home, "config.json"), ({ person: _, ...rest }) => ({
    ...rest,
    ...(empty(person) ? {} : { person }),
  }));
}

// не надпись: русские «ты» и «вы» в английском указании — примеры
const FORMS = {
  informal: both(
    "На «ты»: «посмотри», «твой файл».",
    "When you write in a language with an informal and a formal “you”, use the informal one: in Russian «ты», «посмотри», «твой файл».",
  ),
  formal: both(
    "На «вы»: «посмотрите», «ваш файл».",
    "When you write in a language with an informal and a formal “you”, use the formal one: in Russian «вы», «посмотрите», «ваш файл».",
  ),
};

function rules({ name, form }: Person): string {
  return [
    say(
      "Так пользователь попросил в настройках; это важнее записей в памяти.",
      "The user asked for this in the settings; it outweighs the entries in memory.",
    ),
    ...(name
      ? [
          say(
            `- Называй его «${name}», слово в слово: это его имя или прозвище, а не задача. Когда здороваешься или обращаешься прямо, но не в каждом сообщении. Спросит, как его зовут, — ответь этим именем.`,
            `- Call them “${name}”, word for word: it is their name or nickname, not a task. Do it when you greet them or address them directly, but not in every message. If they ask what their name is, answer with this name.`,
          ),
        ]
      : []),
    ...(form ? [`- ${inLang(FORMS[form])}`] : []),
    say(
      "Это только о твоих словах ему в чате. Письма, файлы и код пиши так, как нужно для дела.",
      "This is only about your words to them in the chat. Write letters, files and code the way the work requires.",
    ),
  ].join("\n");
}

const empty = (p: Person) => !p.name && !p.form;

export const renderPerson = (p: Person): string | null =>
  empty(p) ? null : `${inLang(PERSON_HEADER)}\n${rules(p)}`;

export function renderPersonUpdate(known: Person, now: Person): string | null {
  if (known.name === now.name && known.form === now.form) return null;
  return `${inLang(PERSON_UPDATE_HEADER)}\n${
    empty(now)
      ? say(
          "Пользователь убрал эту настройку: прежняя просьба об имени, «ты» и «вы» больше не действует.",
          "The user removed this setting: the earlier request about the name and the form of address no longer applies.",
        )
      : say(
          `Прежняя просьба больше не действует. ${rules(now)}`,
          `The earlier request no longer applies. ${rules(now)}`,
        )
  }`;
}

/** Что об обращении в этом чате уже сказано. */
export function knownPerson(entries: HistoryEntry[]): Person {
  let known: Person = {};
  for (const { item } of entries) if (item.type === "instructions" && item.person) known = item.person;
  return known;
}
