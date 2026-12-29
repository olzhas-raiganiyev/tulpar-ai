import { both, type Item } from "@harness/protocol";
import { ASK_USER } from "./modes.js";
import { BROWSER } from "./web-guard.js";

type ToolCallItem = Extract<Item, { type: "toolCall" }>;

/** Столько одинаковых вызовов подряд — и модель получает заметку. */
export const REPEATS_NOTE_AT = 3;
/** Столько — и следующий шаг идёт без инструментов: остаётся ответить человеку. */
export const REPEATS_STOP_AT = 5;

export const REPEATS_NOTE = both(
  "[Служебно: этот вызов уже повторён несколько раз, и результат тот же. Повторять его незачем. Если задача решена или проблема не подтвердилась — так и ответь пользователю. Если нет — попробуй другой путь. Об этой записке не пиши.]",
  "[System note: this call has been repeated several times and the result is the same. There is no point in repeating it. If the task is done or the problem was not confirmed, tell the user so. If not, try another way. Do not write about this note.]",
);
export const REPEATS_STOP_NOTE = both(
  "[Служебно: один и тот же вызов повторялся с одним и тем же результатом, поэтому инструменты в этом ходе больше недоступны. Ответь пользователю по тому, что уже видно: что проверено, какой результат, что осталось неясным. Если то, о чём он просит, уже работает, прямо скажи об этом. Об этой записке не пиши.]",
  "[System note: the same call was repeated with the same result, so tools are no longer available in this turn. Answer the user from what is already visible: what was checked, what the result is, what is still unclear. If what they ask about already works, say so plainly. Do not write about this note.]",
);

/** Время работы и часы в выводе каждый раз другие, а результат тот же: «duration_ms 55.88», «(0.30ms)». */
const steady = (text: string) =>
  text
    .replace(/\b(duration(?:_ms)?|time|elapsed)\b[\s:=]*\d+(?:[.,]\d+)?/gi, "$1")
    .replace(/\d+(?:[.,]\d+)?\s?(?:ms|µs|s|sec|seconds|мс|с|сек)(?![\p{L}\d])/giu, "#")
    .replace(/\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?/g, "#");

/** Ждать и нажимать одно и то же — нормальная работа: сборка ещё идёт, «+» в корзине жмут трижды. */
function mayRepeat(item: ToolCallItem): boolean {
  if (item.tool === ASK_USER) return true;
  if (item.tool === BROWSER) return !/"action"\s*:\s*"(?:read|open)"/.test(item.arguments);
  return /\bsleep\s+[\d.]/.test(item.arguments);
}

/**
 * Одинаковые вызовы с одинаковым результатом внутри хода (BUG-070). Новый вызов или новый результат —
 * работа движется, счёт начинается заново: тесты после каждой правки сюда не попадают, а круг
 * «A, B, A, B» попадает.
 */
export class Repeats {
  private readonly seen = new Map<string, { result: string; n: number }>();

  /** Законченный вызов → который он по счёту одинаковый; 0 — такой повторять можно. */
  add(item: ToolCallItem): number {
    if (mayRepeat(item)) return 0;
    const key = `${item.tool}\n${item.arguments}`;
    const result = steady(item.content ?? "");
    const was = this.seen.get(key);
    if (was?.result === result) return ++was.n;
    for (const s of this.seen.values()) s.n = 0;
    this.seen.set(key, { result, n: 1 });
    return 1;
  }
}
