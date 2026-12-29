import { type Item, type LearnState, locale, type MemoryLogEntry, num } from "@harness/protocol";
import { tr } from "./texts/index.js";

/** Модель страницы «Память» и карточек «Запомнил» (P3-07) — без React. */

type ToolCall = Extract<Item, { type: "toolCall" }>;

export interface MemoryCardView {
  /** Номер правки в журнале — для «Отменить». */
  change: number;
  icon: string;
  title: string;
  text: string;
}

/** Карточка удачной записи в память или навыка; null — обычная карточка инструмента. */
export function memoryCard(item: ToolCall): MemoryCardView | null {
  const change = item.metadata?.memoryChange;
  if (item.status !== "completed" || typeof change !== "number") return null;
  let a: Record<string, unknown> = {};
  try {
    a = JSON.parse(item.arguments) as typeof a;
  } catch {
    return null;
  }
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "");
  if (item.tool === "memory") {
    const title = { add: tr.memory.cardAdd, replace: tr.memory.cardReplace, remove: tr.memory.cardRemove }[
      s("action")
    ];
    return title ? { change, icon: "🧠", title, text: s("text") || s("old_text") } : null;
  }
  if (item.tool === "skill_manage") {
    const created = s("action") === "create";
    const text = created ? `${s("name")} — ${s("description")}` : s("name");
    return { change, icon: "🧩", title: created ? tr.memory.cardSkillNew : tr.memory.cardSkillEdit, text };
  }
  return null;
}

export interface LogRow {
  id: number;
  where: string;
  what: string;
  before?: string;
  after?: string;
  /** Откуда правка: тред или «вы». */
  origin: string;
  threadId?: string;
  /** Слова человека, из которых агент сделал запись, разбирая чат (P6-05). */
  quote?: string;
  /** Почему запись изменила еженедельная уборка (P6-06). */
  why?: string;
  undone: boolean;
  /** Можно отменить одну эту правку. */
  canUndo: boolean;
  /** Отменённую правку можно вернуть (BUG-073); у архива навыков отмена — это и есть «Вернуть». */
  canRedo: boolean;
  /** Можно вернуть память к состоянию после неё (навыки журналом не откатываются). */
  canRevert: boolean;
}

export function logRow(e: MemoryLogEntry): LogRow {
  const what =
    e.action === "revert"
      ? e.target === 0
        ? tr.memory.revertedToStart
        : tr.memory.revertedTo(e.target ?? 0)
      : e.action === "undo"
        ? tr.memory.undid(e.target ?? 0)
        : e.action === "redo"
          ? tr.memory.redid(e.target ?? 0)
          : tr.memory.did[e.action];
  return {
    id: e.id,
    where: e.kind === "skill" ? tr.memory.skill(e.name) : e.name,
    what,
    ...(e.before ? { before: e.before } : {}),
    ...(e.after ? { after: e.after } : {}),
    origin:
      e.source === "agent"
        ? (e.threadTitle ?? tr.memory.byAgent)
        : e.source === "user"
          ? tr.memory.byYou
          : tr.memory.byOther,
    ...(e.threadId ? { threadId: e.threadId } : {}),
    // уборка уже привела эти же слова как причину
    ...(e.quote && !cites(e.why, e.quote) ? { quote: short(e.quote) } : {}),
    ...(e.why ? { why: short(e.why) } : {}),
    undone: e.undone,
    canUndo: !e.undone && ["add", "replace", "remove", "archive"].includes(e.action),
    canRedo: e.undone && ["add", "replace", "remove"].includes(e.action),
    canRevert: e.kind !== "skill",
  };
}

const cites = (why: string | undefined, quote: string): boolean => {
  // не надпись: причину пишет ядро
  const cited = /^(?:изменилось: «|changed: “)(.+?)…?[»”]$/.exec(why ?? "")?.[1];
  return cited !== undefined && quote.includes(cited);
};

const MAX_QUOTE = 220;
function short(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_QUOTE ? `${line.slice(0, MAX_QUOTE).replace(/\s+\S*$/, "")}…` : line;
}

/**
 * Записи, которых человек ещё не видел: `seen` — последняя правка прошлого захода. Первый заход: журнал
 * вёлся и раньше, поэтому новыми считаем только записи из разбора чатов и уборки.
 */
export const isNew = (e: MemoryLogEntry, seen: number | null): boolean =>
  e.source === "agent" && !e.undone && (seen === null ? (e.quote ?? e.why) !== undefined : e.id > seen);

/** Строка о разборе чатов под заголовком страницы. */
export function learnLine(s: LearnState): string {
  if (s.now) return tr.memory.learningNow(s.now.title, s.waiting);
  return s.waiting ? tr.memory.learnWaiting(s.waiting) : tr.memory.learnedAll;
}

const WEEK = 7 * 24 * 60 * 60_000;
const day = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: "numeric", month: "long" });
const size = (bytes: number) =>
  bytes < 1_000_000 ? tr.format.smallSize : tr.format.megabytes(num(Math.round(bytes / 100_000) / 10));

/** Строка об уборке: идёт сейчас или чем кончилась и когда следующая. До первой сказать нечего. */
export function tidyLine(s: LearnState): string | null {
  if (s.tidying) return tr.memory.tidying;
  const t = s.tidied;
  if (!t) return null;
  const done = [
    t.removed ? tr.memory.tidyRemoved(t.removed) : "",
    t.changed ? tr.memory.tidyChanged(t.changed) : "",
    t.archived ? tr.memory.tidyArchived(t.archived) : "",
    t.files ? tr.memory.tidyFiles(t.files, size(t.bytes)) : "",
  ].filter(Boolean);
  const at = Date.parse(t.at);
  return tr.memory.tidied(day(at), done.join(", "), day(at + WEEK));
}

/** Сколько символов займут записи (как считает ядро): без пустых строк, заголовков и маркеров. */
export function usedChars(text: string): number {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith("#"))
    .map((l) => l.trim().replace(/^[-*]\s+/, ""))
    .join("\n").length;
}

/** Заполнение от лимита, 0–100. */
export const fill = (used: number, limit: number) => Math.min(100, Math.round((used / limit) * 100));
