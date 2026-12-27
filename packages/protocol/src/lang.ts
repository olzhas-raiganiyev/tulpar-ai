/** Язык надписей (P7-03): один на процесс. Меняют его только окно и приложение, и только целиком. */
export type Lang = "ru" | "en";

let current: Lang = "ru";
export const lang = (): Lang => current;
export const setLang = (l: Lang): void => {
  current = l;
};

/** Правила для дат и чисел. en-GB — чтобы сутки были по 24 часа: так же вводят время в «Расписании». */
export const locale = (): string => (current === "ru" ? "ru" : "en-GB");
/** 12 345 или 12,345. */
export const num = (n: number): string => n.toLocaleString(locale());
/** Готовая запись числа с точкой → с запятой там, где так пишут. */
export const decimal = (text: string): string => (current === "ru" ? text.replace(".", ",") : text);

/** «1 шаг», «2 шага», «5 шагов». */
export function plural(n: number, one: string, few: string, many: string): string {
  const d = Math.abs(n) % 100;
  const u = d % 10;
  if (d > 10 && d < 20) return `${n} ${many}`;
  return `${n} ${u === 1 ? one : u >= 2 && u <= 4 ? few : many}`;
}
/** «1 step», «2 steps». */
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * Словарь на двух языках. Читать в момент показа: `tr.chat.send`. Запомненная при загрузке модуля надпись
 * не сменится вместе с языком — это ловит `scripts/check-texts.mjs`.
 */
export function dictionary<T extends object>(ru: T, en: T): T {
  return new Proxy(ru, { get: (_, key) => (current === "ru" ? ru : en)[key as keyof T] });
}
