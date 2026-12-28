import type { Item } from "@harness/protocol";
import { tr } from "./texts/index.js";

/** Модель карточки субагента (task, P2-08): чистая функция, тестируется без DOM. */
export interface TaskView {
  description: string;
  /** «шагов 4 · вызовов 9» или «работает…». */
  meta: string;
  trace: string[];
  /** Отчёт без служебной первой строки. */
  report: string;
}

export function taskView(item: Extract<Item, { type: "toolCall" }>, liveOutput: string): TaskView {
  let description = "";
  try {
    description = String((JSON.parse(item.arguments) as { description?: unknown }).description ?? "");
  } catch {
    // аргументы ещё стримятся
  }
  const m = item.metadata ?? {};
  const saved = Array.isArray(m.trace) ? m.trace.map(String) : null;
  // пока субагент работает — живой трейс из дельт «→ инструмент аргумент»
  const live = liveOutput
    .split("\n")
    .map((l) => l.replace(/^→ /, "").trim())
    .filter(Boolean);
  const trace = saved ?? live;
  const content = item.content ?? "";
  // не надпись: первую строку отчёта пишет ядро
  const report = /^(?:Отчёт субагента|Report of the explore subagent)/.test(content)
    ? content.slice(content.indexOf("\n") + 1)
    : content;
  const meta =
    item.status === "running" || item.status === "pending"
      ? tr.work.helperLive(trace.length)
      : typeof m.steps === "number"
        ? tr.work.helperDone(String(m.steps), String(m.toolCalls ?? trace.length))
        : "";
  return { description, meta, trace, report };
}
