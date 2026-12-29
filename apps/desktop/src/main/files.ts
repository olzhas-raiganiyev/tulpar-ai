import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, sep } from "node:path";
import { locale } from "@harness/protocol";
import { tr } from "./texts/index.js";

/**
 * Файлы для окна (P4-07, D-076): рендерер не читает диск, а просит main показать миниатюру или
 * системный Quick Look. Только эти типы: html, svg и ярлыки просмотр мог бы исполнить или открыть сеть.
 */
const PREVIEW = new Set(
  (
    "png jpg jpeg heic heif gif webp tif tiff bmp pdf doc docx xls xlsx ppt pptx rtf csv tsv txt md json " +
    "mp3 m4a wav aac flac aif aiff mp4 mov m4v"
  ).split(" "),
);

export function canPreview(path: unknown): path is string {
  if (typeof path !== "string" || !isAbsolute(path)) return false;
  if (!PREVIEW.has(extname(path).slice(1).toLowerCase())) return false;
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * С какой папки открыть системное окно выбора: первая существующая. Временную не предлагаем: без подсказки
 * macOS запоминает последнюю папку и открывала человеку T с тысячами служебных папок (BUG-074).
 */
export function startFolder(wanted: unknown[], temp: string): string | undefined {
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const base = real(temp);
  return wanted.find((p): p is string => {
    if (typeof p !== "string" || !isAbsolute(p)) return false;
    try {
      if (!statSync(p).isDirectory()) return false;
    } catch {
      return false;
    }
    const at = real(p);
    return at !== base && !at.startsWith(base + sep);
  });
}

/** Что можно вставить из буфера без файла на диске (снимок экрана, картинка из браузера). */
const PASTE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/tiff": "tiff",
  "application/pdf": "pdf",
};
const MAX_PASTE = 100 * 1024 ** 2;
/** Час записи с микрофона — 115 МБ. */
const MAX_VOICE = 130 * 1024 ** 2;

/** Вставленные байты ждут отправки во временной папке: при отправке демон сделает свою копию. */
export class PasteStore {
  private dir: string | null = null;
  private n = 0;
  private readonly base: string;

  constructor(base: string) {
    this.base = base;
  }

  save(type: unknown, data: unknown): string {
    const ext = typeof type === "string" && Object.hasOwn(PASTE, type) ? PASTE[type] : undefined;
    if (!ext || !(data instanceof ArrayBuffer)) throw new Error(tr.files.cannotPaste);
    if (data.byteLength > MAX_PASTE) throw new Error(tr.files.pasteTooBig);
    return this.put((n) => tr.files.pasteName(n, ext), data);
  }

  /** Запись с микрофона (U-02): WAV, который собрало окно. */
  saveVoice(data: unknown): string {
    const wav = data instanceof ArrayBuffer && Buffer.from(data, 0, Math.min(12, data.byteLength));
    if (!wav || wav.toString("latin1", 0, 4) !== "RIFF" || wav.toString("latin1", 8, 12) !== "WAVE")
      throw new Error(tr.files.badRecord);
    if (data.byteLength > MAX_VOICE) throw new Error(tr.files.longRecord);
    const at = new Date().toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
    return this.put(() => tr.files.recordName(at.replace(":", ".")), data);
  }

  private put(name: (n: number) => string, data: ArrayBuffer): string {
    this.dir ??= mkdtempSync(join(this.base, "harness-paste-"));
    const sub = join(this.dir, String(++this.n));
    mkdirSync(sub, { mode: 0o700 });
    const file = join(sub, name(this.n));
    writeFileSync(file, Buffer.from(data), { mode: 0o600, flag: "wx" });
    return file;
  }

  dispose(): void {
    if (this.dir) rmSync(this.dir, { recursive: true, force: true });
    this.dir = null;
  }
}
