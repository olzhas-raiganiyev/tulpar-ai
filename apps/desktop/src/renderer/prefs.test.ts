import { beforeEach, expect, it, vi } from "vitest";
import { savedEffort, saveEffort } from "./prefs.js";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => kept.set(k, v),
  });
});

it("рассуждения для новых чатов: выбранное в настройках, если модель так умеет", () => {
  expect(savedEffort(["none", "low"])).toBeUndefined();
  saveEffort("low");
  expect(savedEffort(["none", "low"])).toBe("low");
  // выбор остался от другой модели или модель ещё не загружена
  expect(savedEffort(["none", "high"])).toBeUndefined();
  expect(savedEffort()).toBeUndefined();
});
