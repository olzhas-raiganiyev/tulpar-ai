import type { Item } from "@harness/protocol";
import { tr } from "./texts/index.js";

/** Пропавшие файлы (BUG-033): что команда удалила или затёрла без копии. Без React. */

export interface Lost {
  count: number;
  files: { path: string; kind: "deleted" | "overwritten" | "emptied" }[];
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export function lostIn(item: Item): Lost | null {
  const raw = item.type === "toolCall" ? (item.metadata?.lost as Partial<Lost> | undefined) : undefined;
  if (!raw || typeof raw.count !== "number" || !Array.isArray(raw.files)) return null;
  return { count: raw.count, files: raw.files };
}

/** Что пропало за ход и не вернулось: ни агент не восстановил, ни пользователь не откатил. */
export function lostInTurn(items: Item[]): Lost | null {
  let files: Lost["files"] = [];
  let hidden = 0; // сверх предела списка в metadata
  for (const i of items) {
    const lost = lostIn(i);
    if (lost) {
      files.push(...lost.files);
      hidden += lost.count - lost.files.length;
    }
    if (i.type === "revert" && i.scope === "turn") {
      files = [];
      hidden = 0;
      continue;
    }
    const back = new Set(
      i.type === "revert" ? i.paths : i.type === "toolCall" ? strings(i.metadata?.restored) : [],
    );
    if (back.size) files = files.filter((f) => !back.has(f.path));
  }
  return files.length + hidden ? { count: files.length + hidden, files } : null;
}

/** «Удалены 10 файлов», «Затёрт 1 файл»; вперемешку — «Пропали 3 файла». */
export function lostTitle({ count, files }: Lost): string {
  const [kind, ...others] = new Set(files.map((f) => f.kind));
  return tr.lost[kind && !others.length ? kind : "mixed"](count);
}
