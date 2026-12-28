import { type Lang, lang, setLang } from "@harness/protocol";
import { useSyncExternalStore } from "react";

/**
 * Язык окна (P7-04). Пока его не выбирали — английский, у прежних пользователей тоже (D-107). Выбор хранит
 * само окно, как тему: он нужен до связи с агентом и действует, даже если агент не запустился.
 */
const KEY = "harness.lang";
/** Каждый язык назван по-своему, чтобы его нашёл тот, кто не читает на остальных. */
export const LANGS: { key: Lang; label: string }[] = [
  { key: "en", label: "English" },
  { key: "ru", label: "Русский" }, // не надпись: название языка одинаково в обоих окнах
];

const listeners = new Set<() => void>();

export const savedLang = (): Lang => LANGS.find((l) => l.key === localStorage.getItem(KEY))?.key ?? "en";

/** Сменить язык надписей, страницы и системных окон приложения. */
export function applyLang(l: Lang): void {
  setLang(l);
  document.documentElement.lang = l;
  window.harness?.setLang?.(l);
  for (const cb of listeners) cb();
}

export function chooseLang(l: Lang): void {
  localStorage.setItem(KEY, l);
  applyLang(l);
}

export function onLang(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Для корня окна: язык сменился — всё, что на экране, рисуется заново, а открытая страница остаётся. */
export const useLang = (): Lang => useSyncExternalStore(onLang, lang);
