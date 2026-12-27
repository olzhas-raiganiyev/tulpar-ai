import { afterEach, describe, expect, it } from "vitest";
import { lang, num, setLang } from "../lang.js";
import type { LogEntry } from "../log.js";
import { logFacts, logTitle } from "../log-text.js";
import { noticeText } from "../schedule.js";
import { en } from "./en.js";
import { ru } from "./ru.js";

/** Все надписи словаря: «title.calls» → «текст» или «функция от стольких-то». */
function shape(node: unknown, at = ""): [string, string][] {
  if (typeof node === "function") return [[at, `функция ${node.length}`]];
  if (typeof node === "string") return [[at, "текст"]];
  return Object.entries(node as object).flatMap(([k, v]) => shape(v, at ? `${at}.${k}` : k));
}
const strings = (node: unknown): string[] =>
  typeof node === "string"
    ? [node]
    : typeof node === "function"
      ? [String(node)]
      : Object.values(node as object).flatMap(strings);

afterEach(() => setLang("ru"));

describe("словарь журнала (P7-03)", () => {
  it("ключи обоих языков совпадают", () => {
    expect(shape(en)).toEqual(shape(ru));
  });

  it("в английском нет русских букв и пустых мест там, где есть русский текст", () => {
    expect(strings(en).filter((s) => /[а-яё]/i.test(s))).toEqual([]);
    expect(strings(en).filter((s) => !s)).toHaveLength(strings(ru).filter((s) => !s).length);
  });

  it("по умолчанию русский; смена языка меняет надписи и числа сразу", () => {
    expect(lang()).toBe("ru");
    const e = { id: "1", at: "2026-12-27T10:00:00Z", kind: "gap", missed: 12345 } as unknown as LogEntry;
    expect(logTitle(e).replace(/\s/g, " ")).toBe("Пропущено записей: 12 345");
    setLang("en");
    expect(logTitle(e)).toBe("Records skipped: 12,345");
    expect(num(1.5)).toBe("1.5");
    const start = { id: "1", at: e.at, kind: "action", action: "mode", value: "plan", threadId: "t" };
    expect(logTitle(start as unknown as LogEntry)).toBe("Mode: plan");
    expect(logFacts(start as unknown as LogEntry)).toEqual([["Chat", "t"]]);
  });

  it("новость расписания: «готово» не повторяется ни на одном языке ответа", () => {
    const n = { scheduleId: "s", title: "Цены", kind: "done" as const };
    expect(noticeText({ ...n, text: "Готово, файл в папке" })).toBe("Готово, файл в папке");
    setLang("en");
    expect(noticeText({ ...n, text: "Done, see the file" })).toBe("Done, see the file");
    expect(noticeText({ ...n, text: "3 prices changed" })).toBe("Done. 3 prices changed");
  });
});
