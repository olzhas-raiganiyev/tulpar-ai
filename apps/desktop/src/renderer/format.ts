import {
  locale,
  num,
  type ReasoningEffort,
  type Thread,
  type ThreadInfo,
  type TokenUsage,
} from "@harness/protocol";
import { tr } from "./texts/index.js";

/** Подписи для человека: время, длительность, имена. Чистые функции. */

/** 8 с · 1 мин 12 с · 2 ч 5 мин. */
export function duration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return tr.format.seconds(s);
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? tr.format.minutesSeconds(m, s % 60) : tr.format.minutes(m);
  const h = Math.floor(m / 60);
  return m % 60 ? tr.format.hoursMinutes(h, m % 60) : tr.format.hours(h);
}

/** То же, но от минуты и дольше — без секунд. */
export function roughDuration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return duration(s < 60 ? ms : (s - (s % 60)) * 1000);
}

/** 840 · 1,2 тыс. · 128 тыс. · 1,4 млн. */
export function amount(n: number): string {
  const short = (x: number) => num(x < 100 ? Math.round(x * 10) / 10 : Math.round(x));
  if (n < 1000) return String(n);
  return n < 999_500 ? tr.format.thousands(short(n / 1000)) : tr.format.millions(short(n / 1_000_000));
}

export const usageText = (u: TokenUsage): string => tr.format.usage(amount(u.read), amount(u.written));

/** 25 ток/с; медленнее десяти — с десятыми. */
export const speedText = (perSecond: number): string =>
  tr.format.speed(num(perSecond < 10 ? Math.round(perSecond * 10) / 10 : Math.round(perSecond)));

/** Средняя скорость, с которой модель писала ответ; по паре слов её не посчитать. */
export function averageSpeed(u: TokenUsage | undefined): number | undefined {
  return u?.writeMs && u.writeMs >= 300 && u.written >= 10 ? (u.written / u.writeMs) * 1000 : undefined;
}

/** Режимы рассуждений словами: название, подпись на кнопке, пояснение в меню. */
export const EFFORTS: Record<ReasoningEffort, { label: string; chip: string; hint: string }> = {
  get none() {
    return tr.efforts.none;
  },
  get minimal() {
    return tr.efforts.minimal;
  },
  get low() {
    return tr.efforts.low;
  },
  get medium() {
    return tr.efforts.medium;
  },
  get high() {
    return tr.efforts.high;
  },
  get xhigh() {
    return tr.efforts.xhigh;
  },
};

/** Подробности под курсором: почему «отправлено» намного больше, чем «прочитано». */
export function usageTitle(u: TokenUsage): string {
  return [
    tr.format.usageRead(num(u.read)),
    tr.format.usageWritten(num(u.written)),
    tr.format.usageSent(num(u.sent)),
    ...(u.writeMs ? [tr.format.usageTime(duration(u.writeMs))] : []),
  ].join("\n");
}

/** Время в списке: сегодня — часы, дальше «вчера», «19 дек», прошлые годы — с годом. */
export function when(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return tr.format.yesterday;
  return d
    .toLocaleDateString(locale(), {
      day: "numeric",
      month: "short",
      ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
    })
    .replace(".", "");
}

export { modelName, plural } from "@harness/protocol";

export const baseName = (path: string): string => path.split("/").filter(Boolean).pop() ?? path;

/** Папка пользователя: у треда в отдельной ветке cwd — служебная копия, а не она. */
export function folderOf(t: Thread): string {
  const w = t.worktree;
  return w ? (w.subdir ? `${w.repo}/${w.subdir}` : w.repo) : t.cwd;
}

/** ~/Проекты/сайт; длинный путь — только последние две папки. */
export function shortFolder(path: string): string {
  const p = path.replace(/^\/Users\/[^/]+/, "~");
  const parts = p.split("/");
  return parts.length > 4 ? `…/${parts.slice(-2).join("/")}` : p;
}

export function titleFrom(text: string, max = 60): string {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s.,;:—-]+$/, "")}…`;
}

/** Старые треды названы по папке: в списке, сгруппированном по папкам, это ничего не говорит. */
export function threadTitle(t: Thread, info?: ThreadInfo): string {
  // не надпись: так чат называет ядро
  const generic = t.title === baseName(folderOf(t)) || ["Новый тред", "New chat"].includes(t.title);
  return generic && info?.preview ? titleFrom(info.preview) : t.title;
}

export interface ThreadGroup {
  folder: string;
  name: string;
  threads: Thread[];
}

/** Порядок папок — по самому свежему треду; список уже отсортирован сервером. */
export function groupThreads(threads: Thread[]): ThreadGroup[] {
  const groups = new Map<string, ThreadGroup>();
  for (const t of threads) {
    const folder = folderOf(t);
    const g = groups.get(folder) ?? { folder, name: baseName(folder), threads: [] };
    g.threads.push(t);
    groups.set(folder, g);
  }
  return [...groups.values()];
}
