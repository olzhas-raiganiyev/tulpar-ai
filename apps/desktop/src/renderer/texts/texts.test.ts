import { setLang } from "@harness/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { en as mainEn } from "../../main/texts/en.js";
import { ru as mainRu } from "../../main/texts/ru.js";
import { formatCell, general } from "../cell-format.js";
import { amount, duration, EFFORTS, roughDuration, usageText, when } from "../format.js";
import { lostTitle } from "../lost.js";
import { modelHint } from "../ModelMenu.js";
import { tidyLine } from "../memory.js";
import { daysText, nextText } from "../schedule.js";
import { content } from "../sheet.js";
import { BUILTIN } from "../skills.js";
import { describeStep, siteCard } from "../steps.js";
import { en } from "./en.js";
import { ru } from "./ru.js";

/** Все надписи словаря: «chat.send» → «текст» или «функция от стольких-то». */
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

describe("словари окна и приложения (P7-03)", () => {
  it.each([
    ["окно", ru, en],
    ["приложение", mainRu, mainEn],
  ])("%s: ключи совпадают, пустых и непереведённых нет", (_, russian, english) => {
    expect(shape(english)).toEqual(shape(russian));
    for (const s of strings(english)) {
      expect(s.trim()).not.toBe("");
      expect(s).not.toMatch(/[а-яё«»]/i);
    }
  });
});

describe("английское окно: числа, даты, склонения", () => {
  const now = new Date("2026-12-27T12:00:00");
  it("время и числа", () => {
    setLang("en");
    expect(duration(72_000)).toBe("1 min 12 s");
    expect(roughDuration(72_000)).toBe("1 min");
    expect([840, 1240, 1_400_000].map(amount)).toEqual(["840", "1.2k", "1.4M"]);
    expect(usageText({ read: 1240, written: 20 } as never)).toBe("tokens: 1.2k read, 20 written");
    // сутки по 24 часа: так же вводят время в «Расписании»
    expect(when("2026-12-27T21:05:00", now)).toBe("21:05");
    expect(when("2026-12-26T21:05:00", now)).toBe("yesterday");
    expect(when("2026-12-09T21:05:00", now)).toBe("9 Dec");
  });

  it("расписание", () => {
    setLang("en");
    expect(daysText([1, 2, 3, 4, 5])).toBe("on weekdays");
    expect(daysText([5])).toBe("on Fridays");
    expect(daysText([3, 1])).toBe("Mon, Wed");
    expect(nextText("2026-12-28T09:00:00", now)).toBe("tomorrow at 09:00");
  });

  it("единственное и множественное число", () => {
    setLang("en");
    const file = { path: "a", kind: "deleted" as const };
    expect(lostTitle({ count: 1, files: [file] })).toBe("1 file deleted");
    expect(lostTitle({ count: 21, files: [file, { path: "b", kind: "emptied" }] })).toBe("21 files lost");
  });

  it("таблицы: точка в дробях, английские месяцы, дата не превращается в число", () => {
    setLang("en");
    expect(general(1234.5)).toBe("1234.5");
    expect(formatCell(1234.5, "#,##0.00")).toBe("1,234.50");
    expect(formatCell(0.5, "#.00")).toBe(".50");
    expect(formatCell(true)).toBe("TRUE");
    const date = formatCell(46_000, "d mmmm yyyy");
    expect(date).toBe("9 December 2025");
    const cell = (text: string, value: number, format: string) =>
      content({ text, value, look: { format }, align: "right" });
    expect(cell(date, 46_000, "d mmmm yyyy")).toBe(date);
    // дробь с точкой — число, а не дата
    expect(cell("1.23", 1.2345, "0.00")).toBe("1.2345");
  });

  it("шаги, модель и карточки", () => {
    setLang("en");
    const step = {
      type: "toolCall",
      tool: "read_file",
      status: "completed",
      arguments: '{"path":"/a/Prices.xlsx"}',
      metadata: { lines: 1 },
    };
    expect(describeStep(step as never)).toMatchObject({
      verb: "Read",
      target: "Prices.xlsx",
      note: "1 line",
    });
    expect(describeStep({ ...step, status: "failed" } as never).verb).toBe("Could not read");
    expect(siteCard({ kind: "site", summary: "browser: действия на site.kz" } as never)).toEqual({
      title: "The agent wants to click and fill in fields on site.kz",
      ok: "Yes, on this site",
    });
    expect(modelHint({ key: "m", loaded: false, sizeBytes: 5.4e9 } as never)).toBe(
      "not loaded · needs 5.4 GB",
    );
    expect(tidyLine({ tidying: true } as never)).toBe("Tidying up memory now.");
  });

  it("готовые списки берут язык в момент показа, а не при загрузке", () => {
    const label = () => [EFFORTS.none.label, BUILTIN.verify?.title];
    expect(label()).toEqual(["Выключены", "Проверка себя"]);
    setLang("en");
    expect(label()).toEqual(["Off", "Self-check"]);
  });
});

it("время без секунд: меньше минуты — как есть", () => {
  expect([8_000, 59_400, 60_000, 72_000, 3_600_000, 7_500_000].map(roughDuration)).toEqual([
    "8 с",
    "59 с",
    "1 мин",
    "1 мин",
    "1 ч",
    "2 ч 5 мин",
  ]);
});
