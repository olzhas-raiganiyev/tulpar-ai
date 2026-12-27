import type { ReasoningEffort } from "@harness/protocol";

const EFFORT_KEY = "harness.effort";

/** Рассуждения для новых чатов; `undefined` — не выбирали или нынешняя модель такого режима не умеет. */
export const savedEffort = (efforts: ReasoningEffort[] = []): ReasoningEffort | undefined =>
  efforts.find((e) => e === localStorage.getItem(EFFORT_KEY));

export const saveEffort = (e: ReasoningEffort): void => localStorage.setItem(EFFORT_KEY, e);
