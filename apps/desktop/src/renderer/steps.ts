import type { ApprovalAction, Item } from "@harness/protocol";
import { fileName, shortPaths } from "./attachments.js";

import type { IconName } from "./icons.js";
import { tr } from "./texts/index.js";

type ToolCall = Extract<Item, { type: "toolCall" }>;

/** Шаг агента словами: «Прочитал · Цены.xlsx · 46 строк». */
export interface StepView {
  icon: IconName;
  verb: string;
  target: string;
  note: string;
}

/** Значок инструмента; слова — в словаре. */
const ICONS: Record<string, IconName> = {
  read_file: "doc",
  write_file: "code",
  edit_file: "code",
  bash: "term",
  grep: "search",
  glob: "search",
  list_dir: "folder",
  todo: "list",
  task: "eye",
  memory: "book",
  session_search: "search",
  web_search: "globe",
  web_fetch: "globe",
  browser: "globe",
  council: "council",
  skill_view: "book",
  skill_manage: "book",
};

export function toolArgs(item: ToolCall): Record<string, unknown> {
  try {
    const a: unknown = JSON.parse(item.arguments);
    return a && typeof a === "object" ? (a as Record<string, unknown>) : {};
  } catch {
    return {}; // аргументы ещё приходят
  }
}

/** «https://www.site.kz/ceny?x=1» → «site.kz/ceny»: что за страница, видно и так. */
function shortAddress(url: string): string {
  const u = URL.parse(url);
  if (!u) return url;
  let path = u.pathname;
  try {
    path = decodeURI(path);
  } catch {}
  return u.host.replace(/^www\./, "") + path.replace(/\/$/, "");
}

export function describeStep(item: ToolCall): StepView {
  const a = toolArgs(item);
  const m = item.metadata ?? {};
  const icon = ICONS[item.tool] ?? "code";
  const [doing, did, fail] =
    (item.tool === "browser" && tr.steps.site[String(a.action)]) ||
    (tr.steps.tools[item.tool] ?? tr.steps.other);
  const live = item.status === "pending" || item.status === "running";
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const n = (v: unknown) => (typeof v === "number" ? v : null);
  let verb = live ? doing : item.status === "failed" ? tr.steps.failed(fail) : did;
  if (item.tool === "write_file" && item.status === "completed" && m.created === true)
    verb = tr.steps.created;
  let target = "";
  switch (item.tool) {
    case "bash":
      target = shortPaths(s(a.command)).split("\n")[0] ?? "";
      break;
    case "grep":
    case "glob":
      target = s(a.pattern) && tr.steps.quoted(s(a.pattern));
      break;
    case "session_search":
    case "web_search":
      target = s(a.query) && tr.steps.quoted(s(a.query));
      break;
    case "web_fetch":
      target = shortAddress(s(m.url) || s(a.url));
      break;
    case "browser":
      target =
        a.action === "download"
          ? fileName(s(m.file) || s(a.file) || s(a.url))
          : a.action === "select"
            ? s(a.text) && tr.steps.quoted(s(a.text))
            : s(m.target)
              ? tr.steps.quoted(s(m.target))
              : a.action === "click" || a.action === "type"
                ? ""
                : shortAddress(s(m.url) || s(a.url));
      break;
    case "task":
      target = s(a.description);
      break;
    case "todo":
    case "council":
      break;
    case "read_file":
    case "write_file":
    case "edit_file":
    case "list_dir":
      target = fileName(s(a.path).replace(/\/+$/, ""));
      break;
    default:
      target = s(a.name) || (ICONS[item.tool] ? s(a.text) : item.tool);
  }
  let note = "";
  if (item.status === "completed") {
    const lines = n(m.lines);
    const found = n(m.matches) ?? n(m.count);
    if (item.tool === "read_file" && lines) note = tr.steps.rows(lines);
    else if (item.tool === "council" && n(m.answers)) note = tr.steps.answers(n(m.answers) ?? 0);
    else if (item.tool === "list_dir" && n(m.entries) !== null) note = tr.steps.inside(n(m.entries) ?? 0);
    else if (found !== null) note = found ? tr.steps.found(found) : tr.steps.nothing;
  }
  return { icon, verb, target, note };
}

/**
 * Адрес словами: `%20` и `%3B` прячут от глаз то, что в нём уходит (P5-04). Невидимые знаки убраны, а
 * пробелы и пустые строки сжаты: ими можно увести данные за край карточки.
 */
export function plainAddress(url: string): string {
  try {
    return decodeURIComponent(url)
      .replace(/(?!\s)[\p{Cc}\p{Cf}]/gu, "")
      .replace(/\s*\n\s*/g, "\n")
      .replace(/[^\S\n]+/g, " ");
  } catch {
    return url;
  }
}

/** `browser: отправить форму «Заказать» на site.kz` → чего хочет агент, без приставки. */
const siteAct = (action: ApprovalAction): string => action.summary.replace(/^browser: /, "");
/** Первое действие на сайте: согласия хватает до конца чата. */
// не надпись: слова ядра
const firstOn = (what: string): string | undefined => /^(?:действия на|actions on) (.+)$/.exec(what)?.[1];

/** Чего агент хочет на сайте — для строки шага. */
export function siteWish(action: ApprovalAction): string {
  const what = siteAct(action);
  const site = firstOn(what);
  return site ? tr.steps.actOn(site) : what;
}

/** Карточка действия на сайте (P5-05): заголовок и кнопка. */
export function siteCard(action: ApprovalAction): { title: string; ok: string } {
  const what = siteAct(action);
  const title = tr.steps.wants(siteWish(action));
  if (firstOn(what)) return { title, ok: tr.steps.okSite };
  // не надпись: слова ядра
  if (/^(?:отправить|ввести|submit|type)/.test(what)) return { title, ok: tr.steps.okSend };
  // не надпись: слова ядра
  if (/^(?:скачать|download)/.test(what)) return { title, ok: tr.steps.okDownload };
  // не надпись: слова ядра
  if (/^(?:нажать|click)/.test(what)) return { title, ok: tr.steps.okClick };
  return { title, ok: tr.steps.ok };
}

/** Вывод шага для человека: метки вокруг текста с сайта нужны только модели (P5-04). */
export const stepOutput = (item: ToolCall, text: string): string =>
  item.tool === "web_search" || item.tool === "web_fetch" || item.tool === "browser"
    ? text
        // не надпись: метки ядра
        .replace(/^<<< (?:текст с сайта, метка|text from the website, mark) \w+\n/, "")
        .replace(
          // не надпись: метки ядра
          /\n(?:конец текста с сайта, метка|end of the text from the website, mark) \w+ >>>\n[^\n]*$/,
          "",
        )
    : text;

/** «Консилиум» (S-04): пока идёт — какой ответ пишется; готов — сами ответы, без указаний для модели. */
export const councilProgress = (output: string): string =>
  // не надпись: ход консилиума пишет ядро
  output.match(/(?:ответ \d+ из|answer \d+ of) \d+/g)?.at(-1) ?? "";
export const councilAnswers = (content: string): string =>
  content
    // не надпись: заголовки ядра
    .replace(/^[^\n]*\n+(?=### (?:Ответ|Answer))/, "")
    // не надпись: заголовки ядра
    .replace(/\n+### (?:Что сделать|What to do)\n(?![\s\S]*\n### (?:Что сделать|What to do)\n)[\s\S]*$/, "");

export interface PlanStep {
  content: string;
  status: "pending" | "in_progress" | "completed";
}

export function planSteps(item: ToolCall): PlanStep[] {
  const todos = item.metadata?.todos ?? toolArgs(item).todos;
  return Array.isArray(todos)
    ? todos.filter((t): t is PlanStep => typeof t?.content === "string" && typeof t?.status === "string")
    : [];
}
