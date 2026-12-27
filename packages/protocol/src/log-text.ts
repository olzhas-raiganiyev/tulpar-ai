import { locale, num } from "./lang.js";
import type { LogBody, LogEntry, LogMessage } from "./log.js";
import { modelName } from "./names.js";
import { tr } from "./texts/index.js";

/** Записи журнала словами: одни и те же в окне и в сохранённом файле. */

const whole = (n: number) => num(Math.round(n));
const seconds = (ms: number) =>
  ms < 60_000
    ? tr.seconds(num(Math.round(ms / (ms < 10_000 ? 100 : 1000)) / (ms < 10_000 ? 10 : 1)))
    : tr.minutes(Math.floor(ms / 60_000), Math.round((ms % 60_000) / 1000));

/** «write_file ×3, bash» — одинаковые вызовы одним словом. */
function callNames(calls: string[]): string {
  const counts = new Map<string, number>();
  for (const c of calls) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(", ");
}

/** Длинный путь в строке списка: важен конец, а не папки до него. */
const shortPath = (text: string) => text.replace(/^\/(?:[^/\n]+\/){3,}(?=[^/\n]+\/[^/\n]+$)/, "…/");

/** Разбор чата идёт без модели-исполнителя, но в журнале он такой же шаг, как инструмент (P6-05). */
export const LEARN_TOOL = "learn";
/** Еженедельная уборка памяти и навыков (P6-06). */
export const TIDY_TOOL = "tidy";

export function logTitle(e: LogEntry): string {
  switch (e.kind) {
    case "start":
      return tr.title.started;
    case "request":
      return tr.title.request(modelName(e.model)) + tr.title.purposes[e.purpose];
    case "answer":
      if (e.finish === "stopped") return tr.title.stopped;
      if (e.finish === "length") return tr.title.cut;
      return e.calls.length ? tr.title.calls(callNames(e.calls)) : tr.title.answer;
    case "problem":
      return tr.problems[e.code] ?? tr.problem;
    case "tool":
      if (e.tool === LEARN_TOOL) return tr.title.learned;
      if (e.tool === TIDY_TOOL) return tr.title.tidied;
      return e.ok ? e.tool : tr.title.toolFailed(e.tool);
    case "action": {
      const value =
        e.value && (tr.values[e.action]?.[e.value] ?? (e.action === "model" ? modelName(e.value) : ""));
      const title = `${tr.actions[e.action]}${value ? `: ${value}` : ""}`;
      return e.refused === undefined ? title : tr.title.refused(title);
    }
    case "error":
      return tr.places[e.where];
    case "gap":
      return e.missed ? tr.title.missed(whole(e.missed)) : tr.title.full;
  }
}

/** Скорость ответа, токенов в секунду; по паре слов её не посчитать. */
export function answerSpeed(e: Extract<LogEntry, { kind: "answer" }>): number | undefined {
  const ms = e.totalMs - (e.firstMs ?? e.totalMs);
  return e.written && e.written >= 10 && ms >= 300 ? (e.written / ms) * 1000 : undefined;
}

/** Главное о записи одной строкой — под названием в списке. */
export function logNote(e: LogEntry): string {
  const parts: (string | false | undefined)[] = [e.helper && tr.note.helper];
  if (e.kind === "request")
    parts.push(e.step !== undefined && tr.note.step(e.step), tr.note.messages(whole(e.messages)));
  if (e.kind === "answer") {
    const speed = answerSpeed(e);
    parts.push(
      e.written !== undefined && tr.note.tokens(whole(e.written)),
      speed !== undefined && tr.note.speed(whole(speed)),
      seconds(e.totalMs),
    );
  }
  if (e.kind === "problem") parts.push(e.retry !== undefined && tr.note.retry(e.retry));
  if (e.kind === "tool") parts.push(e.ms >= 100 && seconds(e.ms));
  if (e.kind === "start") parts.push(e.model ? modelName(e.model) : tr.note.noModel);
  const text = e.kind === "action" && e.refused !== undefined ? e.refused : e.text;
  parts.push(text && shortPath(text.replace(/\s+/g, " ").trim()));
  return parts.filter(Boolean).join(" · ");
}

/** Как в сведениях подписан чат: по этой строке окно узнаёт, что из неё сделать ссылку. */
export const chatFact = (): string => tr.facts.chat;

/** Все сведения о записи: «название — значение». */
export function logFacts(e: LogEntry): [string, string][] {
  const out: [string, string | number | undefined | false][] = [];
  if ("model" in e) out.push([tr.facts.model, e.model]);
  if ("server" in e) out.push([tr.facts.server, e.server]);
  out.push(
    [tr.facts.chat, e.threadTitle ?? e.threadId],
    [tr.facts.step, e.step],
    [tr.facts.who, e.helper && tr.facts.explore],
  );
  switch (e.kind) {
    case "start":
      out.push([tr.facts.protocol, e.protocol], [tr.facts.recovered, e.recovered || undefined]);
      break;
    case "request":
      out.push(
        [tr.facts.effort, e.effort && tr.values.effort?.[e.effort]],
        [tr.facts.messages, tr.facts.fresh(whole(e.messages), whole(e.fresh))],
        [tr.facts.tools, whole(e.tools)],
        [tr.facts.size, tr.facts.chars(whole(e.chars))],
        [tr.facts.limit, e.maxTokens && tr.facts.tokens(whole(e.maxTokens))],
      );
      break;
    case "answer": {
      const speed = answerSpeed(e);
      out.push(
        [tr.facts.finish, e.finish && (tr.finish[e.finish] ?? e.finish)],
        [tr.facts.read, e.read !== undefined && tr.facts.tokens(whole(e.read))],
        [tr.facts.cached, e.cached !== undefined && tr.facts.tokens(whole(e.cached))],
        [tr.facts.written, e.written !== undefined && tr.facts.tokens(whole(e.written))],
        [tr.facts.thought, e.thought !== undefined && tr.facts.tokens(whole(e.thought))],
        [tr.facts.first, e.firstMs !== undefined && seconds(e.firstMs)],
        [tr.facts.total, seconds(e.totalMs)],
        [tr.facts.speed, speed !== undefined && tr.note.speed(whole(speed))],
      );
      break;
    }
    case "problem":
      out.push(
        [tr.facts.problem, e.status ? `${e.code} ${e.status}` : e.code],
        [tr.facts.retry, e.retry !== undefined && tr.facts.retryNote(e.retry)],
      );
      break;
    case "tool":
      out.push([tr.facts.took, seconds(e.ms)], [tr.facts.result, e.ok ? tr.facts.done : tr.facts.failed]);
      break;
    case "action":
      if (e.action === "model" || (e.value && !tr.values[e.action]?.[e.value]))
        out.push([tr.facts.chosen, e.value]);
      out.push([tr.facts.refused, e.refused]);
      break;
  }
  return out.flatMap(([k, v]) => (v === undefined || v === false || v === "" ? [] : [[k, String(v)]]));
}

export const roleName = (role: string): string => tr.roles[role] ?? role;

/** Аргументы вызова читаемо; не JSON — как есть. */
export function prettyArguments(raw: string): string {
  try {
    const args = JSON.parse(raw) as Record<string, unknown>;
    if (!args || typeof args !== "object" || Array.isArray(args)) return raw;
    return Object.entries(args)
      .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v, null, 2)}`)
      .join("\n");
  } catch {
    return raw;
  }
}

function messageText(m: LogMessage): string {
  return [
    `[${roleName(m.role)}]`,
    m.text,
    ...(m.calls ?? []).map((c) => `→ ${c.name}\n${prettyArguments(c.arguments)}`),
    ...(m.files ?? []).map((f) => tr.parts.picture(f)),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Запись целиком текстом. `known` — сколько первых сообщений запроса уже было в файле выше. */
export function logText(e: LogEntry, body: LogBody, known = 0): string {
  const part = (name: string, text: string | undefined) => (text ? `${name}:\n${text}` : "");
  const messages = body.messages ?? [];
  return [
    `── ${new Date(e.at).toLocaleString(locale())} · ${logTitle(e)}`,
    ...logFacts(e).map(([k, v]) => `${k}: ${v}`),
    known ? tr.parts.known(whole(known)) : "",
    ...messages.slice(known).map(messageText),
    part(tr.parts.reasoning, body.reasoning),
    part(tr.parts.text, body.text),
    ...(body.calls ?? []).map((c) => part(tr.parts.call(c.name), prettyArguments(c.arguments) || "—")),
    part(tr.parts.arguments, body.arguments && prettyArguments(body.arguments)),
    part(tr.parts.output, body.output),
    part(tr.parts.files, body.files?.join("\n")),
    part(tr.parts.stack, body.stack),
  ]
    .filter(Boolean)
    .join("\n");
}
