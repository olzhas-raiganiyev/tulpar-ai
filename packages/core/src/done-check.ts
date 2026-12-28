import type { ChatMessage } from "@harness/model";
import { both, inLang } from "@harness/protocol";
import type { HistoryEntry } from "./store/store.js";

/**
 * Ложное «готово» (S-02, D-104, BUG-059): модель пишет «обновил адрес», не вызвав ни одного инструмента.
 * Навыком это не лечится: чтобы его открыть, тоже нужен вызов. Поэтому проверяет программа, в два шага:
 * слова ответа, а на подозрение — короткий вопрос модели, просил ли человек дела или текста в чате.
 */

/** Инструменты, после которых «готово» может быть правдой: они что-то меняют или запускают. */
const WORK = new Set(["write_file", "edit_file", "bash", "browser", "memory", "skill_manage"]);

// не надпись: слова из ответов модели
const DID =
  "обновил|заменил|изменил|исправил|поправил|добавил|удалил|убрал|создал|записал|сохранил|переименовал|переместил|перен[её]с|вн[её]с|вписал|дописал|настроил|запустил|установил|выполнил|поменял|заполнил|переписал|скопировал|отправил|скачал|объединил|разделил|отсортировал|сделал|оформил|собрал|положил";
// не надпись: слова из ответов модели
const DONE =
  "обновл[её]н|замен[её]н|измен[её]н|исправлен|добавлен|удал[её]н|убран|создан|записан|сохран[её]н|переименован|перемещ[её]н|перенес[её]н|внес[её]н|настроен|запущен|установлен|выполнен|заполнен|отправлен|скачан|сделан|готов";
const EN =
  "updated|replaced|changed|fixed|corrected|added|removed|deleted|created|saved|renamed|moved|wrote|rewrote|edited|installed|configured|copied|sent|downloaded|merged|sorted|converted|filled in|scheduled|remembered";
/** Без «I» это ещё и приказ или начало совета: «Set the oven to 180». */
const EN_WITH_I = "set|put|made|ran|split|completed|finished|noted";

/** «Обновил…», «Готово. Я заменила…» — в начале предложения: «поставщик обновил цены» сюда не попадает. */
// не надпись: слова из ответов модели
const ACTIVE = new RegExp(
  `^(?:(?:готово|хорошо|да|ок|окей|понял|поняла|конечно|я|уже|вс[её]|и|также|all done|done|okay|ok|sure|great|i|i['’]ve|i have|now|just|also|successfully)[\\s,.!:—–-]+)*(?:(?:${DID})а?|(?:${DID.replaceAll("л|", "ла|")})|${EN})(?!\\p{L})`,
  "iu",
);
/** «I’ve set the port», «The address has been updated», «is now ready». */
const ENGLISH = new RegExp(
  `(?<!\\p{L})(?:i(?:['’]ve| have)?(?: (?:now|also|just|already|successfully))* (?:${EN_WITH_I}|${EN})|(?:has|have)(?: (?:now|already|all|both))* been(?: (?:now|successfully))* (?:${EN}|${EN_WITH_I}|written|filled)|(?:is|are) now (?:${EN}|set|ready|in place))(?!\\p{L})`,
  "iu",
);
/** «Файл не создан», «будет готово» — не о сделанном: после отказа человека толкать модель к делу нельзя. */
// не надпись: слова из ответов модели
const PASSIVE = new RegExp(
  `(?<!\\p{L})(?<!(?<!\\p{L})(?:не|ещ[её]|будет|будут|быть|когда|если)\\s+(?:был[аои]?\\s+)?)(?:${DONE})[аоы]?(?!\\p{L})`,
  "iu",
);
/** «Адрес уже верный, менять нечего» — правда, только если файл в этом ходе открывали. */
const NO_NEED =
  /(?:менять|изменять|исправлять|обновлять)\s+(?:нечего|ничего)|нечего\s+(?:менять|исправлять|обновлять)|(?:изменени|правк)\p{L}*\s+не\s+(?:требу|нужн)|уже\s+(?:верн|актуал|указан|содерж|стоит|записан|совпада)|(?:is|are)\s+already|already\s+(?:correct|up[ -]to[ -]date|set|there|contains?|says|has|matches)|no\s+(?:changes?|edits?|updates?)\s+(?:(?:is|are|was|were)\s+)?(?:needed|required|necessary)|nothing\s+(?:needs\s+)?to\s+(?:be\s+)?(?:chang|updat|fix|edit|correct)|no\s+need\s+to\s+(?:change|update|fix|edit)/iu;
const BARE = /^(?:готово|сделано|(?:it['’]?s |all )?done|all set)(?!\p{L})/iu;

const plain = (text: string) => text.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/[*_`#>«»"✅]/g, "");

/** Говорит ли ответ о сделанном. Лишнее срабатывание стоит одного короткого вопроса модели, не больше. */
export const claimsDone = (text: string): boolean =>
  plain(text)
    .split(/(?<=[.!?…:])\s+|\n+/)
    .map((s) => s.replace(/^[\s\d.)•-]+/, "").trim())
    .some((s) => BARE.test(s) || ACTIVE.test(s) || PASSIVE.test(s) || ENGLISH.test(s));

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
const QUESTION = both(
  "[Служебно: пока не выполняй. Реши только одно: чтобы выполнить это сообщение, нужно менять или создавать файлы, запускать команды, что-то запомнить или сделать на сайте — или достаточно ответить текстом в чате? План, совет, идеи, письмо, перевод, расчёт — это текст, если не просили файл. Ответь одним словом: дело или текст.]",
  "[System note: do not do it yet. Decide only one thing: to fulfil this message, do you need to change or create files, run commands, remember something or do something on a website, or is it enough to reply with text in the chat? A plan, advice, ideas, a letter, a translation or a calculation is text, unless a file was asked for. Reply with one word: work or text.]",
);

/** Сообщения для вопроса «дело или текст»: тот же префикс, поэтому кэш сервера работает. */
export function doneQuestion(messages: ChatMessage[], asked: string): ChatMessage[] {
  const at = messages.findLastIndex(
    (m) => m.role === "user" && typeof m.content === "string" && m.content.includes(asked),
  );
  return [
    ...messages.slice(0, at < 0 ? messages.length : at),
    { role: "user", content: `${asked}\n\n${inLang(QUESTION)}` },
  ];
}

/** Что человек написал в этом ходе последним. */
export function askedIn(entries: HistoryEntry[], turnId: string): string {
  const last = entries.findLast(({ item }) => item.turnId === turnId && item.type === "userMessage")?.item;
  return last?.type === "userMessage" ? last.text : "";
}

export const wantedWork = (reply: string): boolean => /^[^\p{L}]*(дело|work)(?!\p{L})/iu.test(reply);
