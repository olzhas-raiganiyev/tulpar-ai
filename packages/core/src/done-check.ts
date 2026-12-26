import type { ChatMessage } from "@harness/model";
import type { HistoryEntry } from "./store/store.js";

/**
 * Ложное «готово» (S-02, D-104, BUG-059): модель пишет «обновил адрес», не вызвав ни одного инструмента.
 * Навыком это не лечится: чтобы его открыть, тоже нужен вызов. Поэтому проверяет программа, в два шага:
 * слова ответа, а на подозрение — короткий вопрос модели, просил ли человек дела или текста в чате.
 */

/** Инструменты, после которых «готово» может быть правдой: они что-то меняют или запускают. */
const WORK = new Set(["write_file", "edit_file", "bash", "browser", "memory", "skill_manage"]);

const DID =
  "обновил|заменил|изменил|исправил|поправил|добавил|удалил|убрал|создал|записал|сохранил|переименовал|переместил|перен[её]с|вн[её]с|вписал|дописал|настроил|запустил|установил|выполнил|поменял|заполнил|переписал|скопировал|отправил|скачал|объединил|разделил|отсортировал|сделал|оформил|собрал|положил";
const DONE =
  "обновл[её]н|замен[её]н|измен[её]н|исправлен|добавлен|удал[её]н|убран|создан|записан|сохран[её]н|переименован|перемещ[её]н|перенес[её]н|внес[её]н|настроен|запущен|установлен|выполнен|заполнен|отправлен|скачан|сделан|готов";
const EN = "updated|replaced|changed|fixed|added|removed|deleted|created|saved|renamed|moved|wrote|installed";

/** «Обновил…», «Готово. Я заменила…» — в начале предложения: «поставщик обновил цены» сюда не попадает. */
const ACTIVE = new RegExp(
  `^(?:(?:готово|хорошо|да|ок|окей|понял|поняла|конечно|я|уже|вс[её]|и|также|done|ok|i|i've|i have)[\\s,.!:—–-]+)*(?:(?:${DID})а?|(?:${DID.replaceAll("л|", "ла|")})|${EN})(?!\\p{L})`,
  "iu",
);
/** «Файл не создан», «будет готово» — не о сделанном: после отказа человека толкать модель к делу нельзя. */
const PASSIVE = new RegExp(
  `(?<!\\p{L})(?<!(?<!\\p{L})(?:не|ещ[её]|будет|будут|быть|когда|если)\\s+(?:был[аои]?\\s+)?)(?:${DONE})[аоы]?(?!\\p{L})`,
  "iu",
);
/** «Адрес уже верный, менять нечего» — правда, только если файл в этом ходе открывали. */
const NO_NEED =
  /(?:менять|изменять|исправлять|обновлять)\s+(?:нечего|ничего)|нечего\s+(?:менять|исправлять|обновлять)|(?:изменени|правк)\p{L}*\s+не\s+(?:требу|нужн)|уже\s+(?:верн|актуал|указан|содерж|стоит|записан|совпада)|(?:is|are)\s+already|no\s+changes?\s+(?:is|are\s+)?needed/iu;
const BARE = /^(?:готово|сделано|done)(?!\p{L})/iu;

const plain = (text: string) => text.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/[*_`#>«»"✅]/g, "");

/** Говорит ли ответ о сделанном. Лишнее срабатывание стоит одного короткого вопроса модели, не больше. */
export const claimsDone = (text: string): boolean =>
  plain(text)
    .split(/(?<=[.!?…:])\s+|\n+/)
    .map((s) => s.replace(/^[\s\d.)•-]+/, "").trim())
    .some((s) => BARE.test(s) || ACTIVE.test(s) || PASSIVE.test(s));

export const claimsNoNeed = (text: string): boolean => NO_NEED.test(plain(text));

/** Ответу не на что опереться: «сделал» — ни одного удавшегося дела в ходе, «уже верно» — ничего не открыто. */
export function unfounded(answer: string, entries: HistoryEntry[], turnId: string): boolean {
  const used = entries.flatMap(({ item }) =>
    item.turnId === turnId && item.type === "toolCall" && item.status === "completed" ? [item.tool] : [],
  );
  if (used.some((t) => WORK.has(t))) return false;
  return claimsDone(answer) || (used.length === 0 && claimsNoNeed(answer));
}

/**
 * Своего ответа модель здесь не видит: прочитав «обновил», она ему верит и отвечает «текст». Замер на 24
 * просьбах (Qwen4-35B-A3B): с ответом верно 19, без него 23. Слова про план и
 * письмо — из замера S-05: без них план считался «делом», с ними верно 42 просьбы из 42.
 */
const QUESTION =
  "[Служебно: пока не выполняй. Реши только одно: чтобы выполнить это сообщение, нужно менять или создавать файлы, запускать команды, что-то запомнить или сделать на сайте — или достаточно ответить текстом в чате? План, совет, идеи, письмо, перевод, расчёт — это текст, если не просили файл. Ответь одним словом: дело или текст.]";

/** Сообщения для вопроса «дело или текст»: тот же префикс, поэтому кэш сервера работает. */
export function doneQuestion(messages: ChatMessage[], asked: string): ChatMessage[] {
  const at = messages.findLastIndex(
    (m) => m.role === "user" && typeof m.content === "string" && m.content.includes(asked),
  );
  return [
    ...messages.slice(0, at < 0 ? messages.length : at),
    { role: "user", content: `${asked}\n\n${QUESTION}` },
  ];
}

/** Что человек написал в этом ходе последним. */
export function askedIn(entries: HistoryEntry[], turnId: string): string {
  const last = entries.findLast(({ item }) => item.turnId === turnId && item.type === "userMessage")?.item;
  return last?.type === "userMessage" ? last.text : "";
}

export const wantedWork = (reply: string): boolean => /^[^\p{L}]*дело(?!\p{L})/iu.test(reply);
