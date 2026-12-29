import type { ReviewFile } from "./review.js";
import { tr } from "./texts/index.js";

/** Вложения и превью (P4-07): чистые функции, тестируются без DOM. */

/** Мост к файлам в main-процессе. Диск рендерер не читает: просит миниатюру или системный просмотр. */
export interface FilesBridge {
  /** Путь перетащенного или вставленного файла; пустая строка — на диске его нет (снимок экрана). */
  pathFor(file: File): string;
  /** `cwd` — папка чата: с неё откроется окно выбора. */
  pick(cwd?: string): Promise<string[]>;
  savePasted(type: string, data: ArrayBuffer): Promise<string>;
  /** data: URL или null, если показать нечего. */
  thumbnail(path: string, side: number): Promise<string | null>;
  /** Quick Look; false — файла уже нет или такой тип не показываем. */
  preview(path: string): Promise<boolean>;
}

/** Служебный путь копии вложения в карточках — просто имя: «📎 счёт.pdf». */
export const shortPaths = (text: string): string =>
  text.replace(/\/[^'"\n]*?\/attachments\/att_[0-9a-f]{12}\//g, "📎 ");

export const MAX_FILES = 20;

export const fileName = (path: string): string => path.split("/").pop() ?? path;

const KINDS: [RegExp, string][] = [
  [/\.(png|jpe?g|heic|heif|gif|webp|tiff?|bmp)$/i, "🖼"],
  [/\.pdf$/i, "📕"],
  [/\.(docx?|rtf)$/i, "📄"],
  [/\.(xlsx?)$/i, "📊"],
  [/\.(pptx?)$/i, "📽"],
  [/\.(mp3|m4a|wav|aac|flac|aiff?|ogg|opus)$/i, "🎧"],
  [/\.(mp4|mov|m4v|mkv|webm|avi)$/i, "🎬"],
];
export const fileIcon = (path: string): string => KINDS.find(([re]) => re.test(path))?.[1] ?? "📎";

/** Файл смотрят глазами, а не построчно. Небольшой PDF git считает текстом и отдаёт его diff (BUG-030). */
export const isVisual = (path: string): boolean => KINDS.some(([re]) => re.test(path));

/** Добавить без повторов; лишнее сверх предела не теряем молча. */
export function addFiles(have: string[], more: string[]): { files: string[]; error?: string } {
  const all = [...new Set([...have, ...more])];
  return all.length > MAX_FILES
    ? { files: all.slice(0, MAX_FILES), error: tr.composer.tooMany(MAX_FILES) }
    : { files: all };
}

export const fullPath = (path: string, cwd: string): string =>
  path.startsWith("/") ? path : `${cwd.replace(/\/+$/, "")}/${path}`;

/** Документы, картинки и записи, которые ход создал или изменил: их показываем под ответом. */
export function resultFiles(files: ReviewFile[], cwd: string): string[] {
  return files
    .filter((f) => f.status !== "deleted" && isVisual(f.path))
    .map((f) => fullPath(f.path, cwd))
    .slice(0, 12);
}

/** Что это за файл — словом под именем в карточке. */
export function fileType(path: string): string {
  const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
  if (/^(docx?|rtf)$/.test(ext)) return "Word";
  if (/^xlsx?$/.test(ext)) return "Excel";
  if (/^pptx?$/.test(ext)) return "PowerPoint";
  if (/^(md|txt)$/.test(ext)) return tr.files.text;
  if (/^(mp3|m4a|wav|aac|flac|aiff?|ogg|opus)$/.test(ext)) return tr.files.sound;
  if (/^(mp4|mov|m4v|mkv|webm|avi)$/.test(ext)) return tr.files.video;
  if (isVisual(path) && ext !== "pdf") return tr.files.picture;
  return ext ? ext.toUpperCase() : tr.files.file;
}
