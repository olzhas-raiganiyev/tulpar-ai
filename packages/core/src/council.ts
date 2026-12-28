import type { ChatMessage } from "@harness/model";
import { both, inLang, say } from "@harness/protocol";

/**
 * «Консилиум» (S-04, D-106): та же модель отвечает на вопрос ещё дважды, не видя прежних ответов, и сводит всё
 * в один. Приём панели и судьи известен по Fusion (OpenRouter) и Mixture-of-Agents; код свой, всё на этом Mac.
 * Начинается, когда агент уже готов ответить: файлы и сайты прочитаны, и все ответы стоят на одних данных.
 */
export const COUNCIL = "council";

/** Углы для новых ответов: одинаковые вопросы при низкой температуре дали бы один и тот же текст. */
const ANGLES = [
  both(
    "Начни не с вывода, а с условий: выпиши факты и ограничения, реши по шагам и проверь результат вторым способом. Только потом формулируй ответ.",
    "Start not with the conclusion but with the conditions: write down the facts and constraints, solve it step by step and check the result in a second way. Only then word the answer.",
  ),
  both(
    "Первый ответ, который приходит в голову на такой вопрос, часто неверен или неполон. Найди, где в нём подвох и что обычно упускают, и ответь с учётом этого.",
    "The first answer that comes to mind for a question like this is often wrong or incomplete. Find the catch in it and what people usually miss, and answer with that in mind.",
  ),
] as const;
export const COUNCIL_ANSWERS = ANGLES.length + 1;

const DRAFT = both(
  "[Служебно: ответь на последнее сообщение пользователя полностью и самостоятельно, прямо сейчас и без инструментов: всё нужное уже есть выше. {angle} Об этой записке не упоминай.]",
  "[System note: answer the user's last message fully and on your own, right now and without tools: everything you need is already above. {angle} Do not mention this note.]",
);

export const draftMessages = (messages: ChatMessage[], n: number): ChatMessage[] => [
  ...messages,
  { role: "user", content: inLang(DRAFT).replace("{angle}", inLang(ANGLES[n] ?? "")) },
];
export const DRAFTS = ANGLES.length;

/** Что модель получает перед итоговым ответом. Первый ответ она видит в переписке: это её собственный. */
export function councilReport(drafts: string[]): string {
  const list = drafts
    .map((d, i) => say(`### Ответ ${i + 2}\n${d}`, `### Answer ${i + 2}\n${d}`))
    .join("\n\n");
  return say(
    `Независимых ответов на тот же вопрос, кроме твоего первого: ${drafts.length}.\n\n${list}\n\n### Что сделать
Сравни все ответы, включая свой первый. Где сходятся — скорее всего верно. Где расходятся — реши по фактам из переписки, а не по большинству: чаще ошибаются в одном и том же. Спорное место проверь одним коротким расчётом или инструментом, сошедшееся не пересчитывай. Возьми из каждого то, что упустили остальные. Чего проверить нельзя — так и скажи.
Потом напиши один окончательный ответ на вопрос пользователя, полный и связный, как будто он единственный. Начни сразу с ответа, черновик проверки не пиши. Выполни все просьбы пользователя о виде ответа: язык, длину, формат, последнюю строку. Не упоминай другие ответы, сравнение и консилиум.`,
    `Independent answers to the same question, besides your first one: ${drafts.length}.\n\n${list}\n\n### What to do
Compare all the answers, including your first one. Where they agree, it is most likely correct. Where they differ, decide by the facts from the conversation, not by majority: they are often wrong about the same thing. Check the disputed point with one short calculation or tool, do not recalculate what agrees. Take from each what the others missed. If something cannot be checked, say so.
Then write one final answer to the user's question, complete and coherent, as if it were the only one. Start with the answer right away, do not write out the comparison draft. Follow all the user's requests about the form of the answer: language, length, format, last line. Do not mention the other answers, the comparison or the council.`,
  );
}
