/** Язык надписей (P7-03): один на процесс. Меняют его только окно и приложение, и только целиком. */
export const LANG_CODES = ["ru", "en"] as const;
export type Lang = (typeof LANG_CODES)[number];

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

/**
 * Текст ядра на двух языках (P7-05, D-113): указания для модели, ответы инструментов, ошибки. Оба варианта
 * стоят рядом, чтобы правка одного не забывала про другой. Язык берётся в момент вызова.
 */
export const say = <T>(ru: T, en: T): T => (current === "ru" ? ru : en);

const pairs = new Map<string, string>();
/**
 * То же для постоянных и описаний в схемах: при загрузке модуля язык ещё неизвестен. Возвращает русский
 * текст и запоминает английский; там, где текст уходит модели или человеку, его читают через `inLang`.
 */
export function both(ru: string, en: string): string {
  const known = pairs.get(ru);
  // не надпись: ошибка для разработчика
  if (known !== undefined && known !== en) throw new Error(`Два перевода одного текста: ${ru.slice(0, 60)}`);
  pairs.set(ru, en);
  return ru;
}
/** Английский вариант: чтобы собрать из него другой текст. */
export const english = (ru: string): string => pairs.get(ru) ?? ru;
export const inLang = (ru: string): string => (current === "ru" ? ru : english(ru));
/** В чатах есть записи на обоих языках: этот ли текст в записи. */
export const sameText = (text: string, ru: string): boolean => text === ru || text === english(ru);

/** `inLang` для всех строк внутри: схемы инструментов. */
export function allInLang<T>(v: T): T {
  if (current === "ru") return v;
  const walk = (x: unknown): unknown =>
    typeof x === "string"
      ? english(x)
      : Array.isArray(x)
        ? x.map(walk)
        : x && typeof x === "object"
          ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]))
          : x;
  return walk(v) as T;
}
