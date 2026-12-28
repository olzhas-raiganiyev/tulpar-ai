import type { ChatMessage } from "@harness/model";
import { say } from "@harness/protocol";

/**
 * Испорченные слова в русском ответе (BUG-066): модель вставляет в слово кусок другого языка («Чудotron»,
 * «за电视») или склеивает русское слово с английским («илиWindow»). Бренды, термины и английские слова,
 * стоящие отдельно, — не ошибка: их здесь не трогаем.
 */

/** Код, адреса ссылок и сами ссылки: там буквы важнее грамотности. */
const NOT_PROSE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`|\]\([^)\s]*\)|https?:\/\/\S+)/;
const WORD = /[^\s+*«»"“”()[\]|;:!?—–/\\<>]+/gu;
const EDGES = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

const FOREIGN =
  "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\p{Script=Arabic}\\p{Script=Thai}]";
const GLUED = new RegExp(
  `\\p{Script=Cyrillic}[a-z]|[a-z]\\p{Script=Cyrillic}|\\p{Script=Cyrillic}[-.,]?${FOREIGN}|${FOREIGN}-?\\p{Script=Cyrillic}|[a-z]${FOREIGN}|${FOREIGN}[a-z]`,
  "iu",
);
/** «SMSка», «iPhoneы», «Telegramе»: русское окончание у названия — так пишут. */
const ENDING = /^(?:[A-Z]{2,}[а-яё]+|(?=[a-z]*[A-Z])[A-Za-z0-9]+[а-яё]{1,3})$/;
const FILE = /\.[a-z][a-z0-9]{0,4}$/i;

/** «лучшие.书中»: чужое слово прилипло к точке или запятой — это отдельное слово, пробел потерян. */
const STUCK = new RegExp(`(?<=\\p{Script=Cyrillic}[.,])(?=${FOREIGN})`, "u");

/** Союз или предлог, к которому приклеилось слово: «иwindowsill». Модель в замене его часто теряет. */
// не надпись: русские предлоги
const PREFIX = new RegExp(
  `^(?:или|и|а|но|не|на|за|в|с|со|к|от|до|из|о|об|по|у|для)(?=[a-z]|${FOREIGN})`,
  "iu",
);

const MAX_WORDS = 12;
export const WORDS_MAX_TOKENS = 300;

const broken = (word: string) => GLUED.test(word) && !ENDING.test(word) && !FILE.test(word);
const letters = (text: string, script: RegExp) => text.match(script)?.length ?? 0;

/** Нечётные куски — код и ссылки. */
const pieces = (text: string) => text.split(NOT_PROSE);

const ALIEN = new RegExp(`^${FOREIGN}+$`, "u");
/** «Суши (寿司)», «东京» в кавычках — написано нарочно. */
const QUOTED = /[«"“(['`]$/u;
/** Речь о другом языке или он в чате уже есть: отдельные иероглифы там на месте. */
// не надпись: слова из чата
const ABOUT_LANGUAGE = new RegExp(
  `${FOREIGN}|иерогл|кандзи|перев[её]|язык|япон|кита|коре[йя]|араб|тайск`,
  "iu",
);

/** Меняет каждое испорченное слово на то, что вернёт `fix`. */
const eachBroken = (prose: string, fix: (word: string) => string | undefined) =>
  prose.replace(WORD, (raw: string, at: number) =>
    raw
      .split(STUCK)
      .map((part, i, all) => {
        const word = part.replace(EDGES, "");
        const fixedWord =
          i > 0 || broken(word) || (ALIEN.test(word) && !QUOTED.test(prose.slice(0, at)))
            ? fix(word)
            : undefined;
        if (fixedWord === undefined) return part;
        // замену модель иногда пишет вместе с соседом слева: «Archer C系列» → «Archer C-серия»
        const left = i ? "" : (/\S+(?=\s+$)/.exec(prose.slice(0, at))?.[0] ?? "");
        const to = left && fixedWord.startsWith(`${left} `) ? fixedWord.slice(left.length + 1) : fixedWord;
        const fixed = part.replace(word, () => to);
        if (!i) return fixed;
        return ` ${all[i - 1]?.endsWith(".") ? fixed.charAt(0).toUpperCase() + fixed.slice(1) : fixed}`;
      })
      .join(""),
  );

/** Слова, испорченные явно. Что уже было в чате (имя файла, ник), ошибкой не считаем. */
export function brokenWords(text: string, chat: ChatMessage[]): string[] {
  const prose = pieces(text).filter((_, i) => i % 2 === 0);
  const all = prose.join(" ");
  if (letters(all, /\p{Script=Cyrillic}/gu) <= letters(all, /[a-z]/gi)) return [];
  const found = new Set<string>();
  for (const p of prose)
    eachBroken(p, (word) => {
      found.add(word);
      return undefined;
    });
  if (!found.size) return [];
  const seen = JSON.stringify(chat.filter((m) => m.role !== "system"));
  const foreign = ABOUT_LANGUAGE.test(seen);
  return [...found].filter((w) => !seen.includes(w) && !(foreign && ALIEN.test(w))).slice(0, MAX_WORDS);
}

/** Кусок ответа вокруг слова: без него модель поясняет и пересказывает вместо замены. */
function around(text: string, word: string): string {
  const at = text.indexOf(word);
  return text.slice(Math.max(0, at - 40), at + word.length + 30).replace(/\s+/g, " ");
}

export function wordsQuestion(chat: ChatMessage[], answer: string, words: string[]): ChatMessage[] {
  return [
    ...chat,
    { role: "assistant", content: answer },
    {
      role: "user",
      // не надпись: в английском указании русские слова — пример
      content: say(
        `Исправь в своём ответе испорченные слова: внутрь попал кусок другого языка или слиплись два слова.

${words.map((w, i) => `${i + 1}. ${w} (место: …${around(answer, w)}…)`).join("\n")}

Напиши только исправленные слова тем же списком: строк — ${words.length}, в каждой номер и правильный вариант по-русски, который встанет на то же место по смыслу и форме. Сам ответ не повторяй, ничего не поясняй. Например, для «1. илиWindow» строка будет «1. или окно». Названия и принятые термины оставь как есть.`,
        `Correct the broken words in your reply: a piece of another language got inside or two words ran together.

${words.map((w, i) => `${i + 1}. ${w} (place: …${around(answer, w)}…)`).join("\n")}

Write only the corrected words as the same list: ${words.length} lines, each with the number and the correct Russian word that fits the same place in meaning and form. Do not repeat the reply itself, do not explain anything. For example, for “1. илиWindow” the line will be “1. или окно”. Leave names and established terms as they are.`,
      ),
    },
  ];
}

/** Подставляет замены, которым можно верить; остальные слова остаются как были. */
export function fixWords(text: string, words: string[], reply: string): string {
  const fixes = new Map<string, string>();
  // по номеру, а не по слову: само испорченное слово модель переписывает уже исправленным
  for (const [, n, line = ""] of reply.matchAll(/^\s*(\d+)[.)]\s*(.+)$/gm)) {
    const from = words[Number(n) - 1];
    const to = line
      .split(/=>|->|→/)
      .at(-1)
      ?.replace(/^[\s«"*`]+|[\s»"*`]+$/g, "");
    if (!from || !to || fixes.has(from) || !fits(from, to)) continue;
    const whole = keepRussian(from, to);
    if (whole) fixes.set(from, whole);
  }
  if (!fixes.size) return text;
  return pieces(text)
    .map((p, i) => (i % 2 ? p : eachBroken(p, (word) => fixes.get(word))))
    .join("");
}

/** Русская половина слипшегося слова в замене должна остаться; нет — вернуть её или не верить замене. */
function keepRussian(from: string, to: string): string | undefined {
  const has = (part: string) => to.toLowerCase().includes(part.toLowerCase());
  const [prefix] = from.match(PREFIX) ?? [];
  if (prefix) {
    if (to.toLowerCase().startsWith(prefix.toLowerCase())) return to;
    const small = /^[a-z]/.test(from.slice(prefix.length));
    return `${prefix} ${small ? to.charAt(0).toLowerCase() + to.slice(1) : to}`;
  }
  // имя или название: «Конheim» → «Гамлет» — уже выдумка, лучше оставить как есть
  const [name] = from.match(/^\p{Script=Cyrillic}{1,4}(?!\p{Script=Cyrillic})/u) ?? [];
  if (name && /^\p{Lu}/u.test(name) && !has(name)) return undefined;
  const [head = ""] = from.match(/^\p{Script=Cyrillic}{5,}/u) ?? [];
  if (!head || has(head.slice(0, 4))) return to;
  return new RegExp(`^${FOREIGN}`, "u").test(from.slice(head.length)) ? `${head} ${to}` : undefined;
}

function fits(from: string, to: string): boolean {
  const digits = (s: string) => s.replace(/\D/g, "");
  return (
    /\p{L}/u.test(to) &&
    !/[?!:;()…]/.test(to) &&
    !to.split(/\s+/).some((w) => GLUED.test(w)) &&
    to.length <= Math.max(24, from.length * 2) &&
    to.split(/\s+/).length <= 4 &&
    digits(from) === digits(to)
  );
}
