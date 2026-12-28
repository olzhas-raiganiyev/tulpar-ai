import type { ChatMessage } from "@harness/model";
import { both, inLang } from "@harness/protocol";
import { NUDGE_TEXT } from "./nudges.js";
import { SKILL_VIEW, type Skill, type SkillStore } from "./skills.js";
import type { HistoryEntry } from "./store/store.js";

/**
 * Какой из навыков, включённых человеком, подходит к сообщению (S-03, D-105). Из списка в промпте Qwen4 без
 * рассуждений открывала нужный в одном случае из четырёх, а на прямой вопрос отвечает верно. Поэтому
 * спрашивает программа, одним словом, и кладёт текст навыка сразу за сообщением.
 */
const QUESTION = both(
  `[Служебно: на сообщение выше пока не отвечай. Есть готовые порядки работы:
{list}

Подходит ли один из них к последнему сообщению пользователя? Он нужен, если пользователь просит именно такую работу. Простой вопрос, перевод, короткая правка, разговор, создание письма или таблицы — «нет». Ответь одним словом: имя порядка или «нет».]`,
  `[System note: do not answer the message above yet. There are ready procedures:
{list}

Does one of them fit the user's last message? It is needed if the user asks for exactly this kind of work. A simple question, a translation, a small correction, a conversation, writing a letter or making a spreadsheet is “no”. Reply with one word: the name of the procedure or “no”.]`,
);

/** «Да», «спасибо», «продолжай» — навык тут не выбирают. */
const MIN_WORDS = 3;

/** Навыки, из которых выбираем: включены человеком и в этом чате ещё не звучали. */
export function candidates(
  message: string,
  skills: SkillStore,
  cwd: string,
  entries: HistoryEntry[],
): Skill[] {
  if ((message.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) < MIN_WORDS) return [];
  return skills.optional(cwd).filter((s) => !entries.some((e) => used(e, s.name)));
}

const used = ({ item }: HistoryEntry, name: string) =>
  (item.type === "nudge" && item.kind === "skillHint" && item.text.includes(` ${name}.`)) ||
  (item.type === "toolCall" && item.tool === SKILL_VIEW && item.arguments.includes(`"${name}"`));

export const pickQuestion = (messages: ChatMessage[], from: Skill[]): ChatMessage[] => [
  ...messages,
  {
    role: "user",
    content: inLang(QUESTION).replace("{list}", () =>
      from.map((s) => `- ${s.name} — ${s.description}`).join("\n"),
    ),
  },
];

/** Имя из ответа; несколько имён или ни одного — не выбрано. */
export function picked(reply: string, from: Skill[]): Skill | undefined {
  const named = from.filter((s) => new RegExp(`(?<![\\w-])${s.name}(?![\\w-])`, "i").test(reply));
  return named.length === 1 ? named[0] : undefined;
}

export const pickedText = (skill: Skill, body: string, task: string): string =>
  inLang(NUDGE_TEXT.skillPick)
    .replace("{name}", skill.name)
    .replace("{body}", () => body)
    .replace("{task}", () => task.slice(0, 600));
