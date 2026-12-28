import { join } from "node:path";
import { LANG_CODES, type Lang, lang, setLang } from "@harness/protocol";
import { readConfig, updateConfig } from "./config-file.js";
import type { HistoryEntry } from "./store/store.js";

/**
 * Язык агента (P7-05, D-113): указания модели, карточки и ошибки идут на языке окна. Главный выбор хранит
 * само окно и называет его при каждом подключении; копия в `config.json` нужна запускам без окна.
 */
const file = (home: string) => join(home, "config.json");

/** Окно ещё ни разу не подключалось — язык остаётся прежним. */
export function startLang(home: string): void {
  const saved = readConfig(file(home)).lang;
  const l = LANG_CODES.find((x) => x === saved);
  if (l) setLang(l);
}

export function saveLang(home: string, l: Lang): void {
  if (lang() !== l) setLang(l);
  if (readConfig(file(home)).lang !== l) updateConfig(file(home), (cfg) => ({ ...cfg, lang: l }));
}

const WORD = /\p{L}{2,}/gu;
const RUSSIAN = /[а-яё]/i;

/**
 * Человек пишет не на языке окна, а ответы и ошибки инструментов приходят на нём — и модель переходила на
 * язык инструментов (BUG-068). Заметка идёт сразу после них, со словами самого человека: правила в начале
 * указаний не хватало. В историю не пишется; язык совпадает — её нет, и запрос прежний до буквы.
 */
export function replyNote(entries: HistoryEntry[]): string | undefined {
  // «ok» и «yes» о языке ничего не говорят: смотрим на прежние слова
  const words = entries
    .flatMap(({ item }) => (item.type === "userMessage" ? [item.text] : []))
    .findLast((t) => RUSSIAN.test(t) || (t.match(WORD) ?? []).length >= 3);
  if (!words || RUSSIAN.test(words) === (lang() === "ru")) return undefined;
  const said = words.replace(/\s+/g, " ").trim().slice(0, 200);
  return `[Note from the app. The user wrote: “${said}”. Write your reply in the same language as these words, not in ${lang() === "ru" ? "Russian" : "English"}.]`;
}
