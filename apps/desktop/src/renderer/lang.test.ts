import { lang, setLang } from "@harness/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyLang, chooseLang, LANGS, savedLang } from "./lang.js";
import { tr } from "./texts/index.js";

const kept = new Map<string, string>();
const told: string[] = [];
const page = { documentElement: { lang: "" } };
beforeEach(() => {
  kept.clear();
  told.length = 0;
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => kept.set(k, v),
  });
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", { harness: { setLang: (l: string) => told.push(l) } });
});
afterEach(() => {
  setLang("ru");
  vi.unstubAllGlobals();
});

it("пока язык не выбирали, окно английское — и у тех, кто уже пользовался приложением", () => {
  kept.set("harness.theme", "dark");
  applyLang(savedLang());
  expect(tr.settings.title).toBe("Settings");
  expect(page.documentElement.lang).toBe("en");
  // выбором это не считается: запоминаем только то, что нажал человек
  expect(kept.has("harness.lang")).toBe(false);
});

it("выбор действует сразу, доходит до системных окон и остаётся после перезапуска", () => {
  chooseLang("ru");
  expect([tr.settings.title, page.documentElement.lang, ...told]).toEqual(["Настройки", "ru", "ru"]);
  setLang("en");
  applyLang(savedLang());
  expect(lang()).toBe("ru");
});

it("неизвестный язык в хранилище — английский", () => {
  kept.set("harness.lang", "kk");
  expect(savedLang()).toBe("en");
});

it("в приложении без моста (браузер, прежняя сборка) язык тоже меняется", () => {
  vi.stubGlobal("window", {});
  chooseLang("ru");
  expect(tr.settings.title).toBe("Настройки");
});

it("языки в списке названы сами по себе, одинаково в обоих окнах", () => {
  const names = () => LANGS.map((l) => l.label);
  const ru = names();
  setLang("en");
  expect(names()).toEqual(ru);
  expect(ru).toEqual(["English", "Русский"]);
});
