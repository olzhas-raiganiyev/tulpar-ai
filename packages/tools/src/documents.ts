import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { both, inLang, lang, say } from "@harness/protocol/lang";
import { DEFAULT_OUTPUT_LIMIT } from "./truncate.js";
import { type RawImage, ToolError, type ToolOutcome } from "./types.js";

/**
 * Чтение документов (P4-02, D-071): Python-скрипт `python/read_document.py` в отдельном окружении.
 * Процесс запускает воркер файловых инструментов, поэтому на него действует та же песочница:
 * сети нет, запись вне рабочей папки запрещает ОС.
 */
export const DOCUMENT_TYPES = new Set([".pdf", ".docx", ".docm", ".xlsx", ".xlsm", ".pptx", ".pptm"]);
const OLD_OFFICE = new Set([".doc", ".xls", ".ppt"]);

const MAX_FILE = 100 * 1024 * 1024;
const MAX_ANSWER = 64 * 1024 * 1024;
const TIMEOUT_MS = 90_000;
/** Длинный абзац переносится, а не обрезается: в документе строка — это целый абзац. */
const WRAP = 400;
/** Страница ответа целиком влезает в лимит инструмента: иначе из середины пропал бы текст. */
export const PAGE_CHARS = DEFAULT_OUTPUT_LIMIT - 400;

/** Имя файла в окружении: из какого uv.lock оно собрано. */
export const ENV_MARK = "harness-lock.sha256";

/** Папка Python-проекта: рядом с пакетом, а в собранном приложении — рядом с бандлом. */
export function documentsProject(): string {
  for (const rel of ["../python/", "./python/"]) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(join(dir, "read_document.py"))) return dir;
  }
  throw new Error(
    say(
      "Нет скрипта чтения документов (python/read_document.py)",
      "The document reading script is missing (python/read_document.py)",
    ),
  );
}

export const envPython = (envDir: string) => join(envDir, "bin", "python");

/** Строка для bash без подстановок. */
export const shellQuote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;

/**
 * Команда `docpy` в bash (P4-04): Python с библиотеками документов и модулем `docs_kit`. Функция, а не папка
 * окружения в PATH: `python3` пользователя с его пакетами остаётся прежним.
 */
export function docpyEnv(envDir: string): Record<string, string> {
  const python = shellQuote(envPython(envDir));
  return {
    "BASH_FUNC_docpy%%": say(
      `() { if [ -x ${python} ]; then PYTHONPATH=${shellQuote(documentsProject())} ${python} "$@"; ` +
        `else echo 'Работа с документами не установлена. Попроси пользователя выполнить в терминале: harness docs install' >&2; return 127; fi; }`,
      `() { if [ -x ${python} ]; then PYTHONPATH=${shellQuote(documentsProject())} ${python} "$@"; else echo 'Working with documents is not installed. Ask the user to run in the terminal: harness docs install' >&2; return 127; fi; }`,
    ),
  };
}

/** Папка для PATH: в ней один файл `docpy`, чтобы команду находил и `which` (BUG-050). */
export const docpyBin = () => join(documentsProject(), "bin");

export const lockHash = (project = documentsProject()) =>
  createHash("sha256")
    .update(readFileSync(join(project, "uv.lock")))
    .digest("hex");

export type EnvState = "missing" | "outdated" | "ready";

export function documentsEnvState(envDir: string): EnvState {
  if (!existsSync(envPython(envDir))) return "missing";
  try {
    return readFileSync(join(envDir, ENV_MARK), "utf8").trim() === lockHash() ? "ready" : "outdated";
  } catch {
    return "outdated";
  }
}

export const isDocument = (path: string) => DOCUMENT_TYPES.has(extname(path).toLowerCase());

export const IMAGE_TYPES = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".heic",
  ".heif",
  ".webp",
  ".gif",
  ".bmp",
  ".tif",
  ".tiff",
]);
export const isImage = (path: string) => IMAGE_TYPES.has(extname(path).toLowerCase());

/** Сканов за один вызов: каждый — до ~1 700 токенов, остальные — следующим вызовом по offset. */
export const MAX_IMAGES = 4;

/** Токены картинки у Qwen-VL: один на квадрат 32×32 плюс начало и конец. */
export const imageTokens = (width: number, height: number) =>
  Math.ceil(width / 32) * Math.ceil(height / 32) + 2;

interface Answer {
  text: string;
  kind: string;
  count: number | null;
  /** [строка текста с 0, страница PDF] — страницы-сканы. */
  scans: [number, number][];
}

export interface PageImage extends RawImage {
  /** Размер исходной картинки. */
  source?: [number, number];
  frames?: number;
  page?: number;
}

/** Последние прочитанные документы: чтение по частям не разбирает файл заново. */
const cache = new Map<string, Promise<{ answer: Answer; lines: string[]; scans: Map<number, number> }>>();
const CACHE_SIZE = 4;

/** Язык ответов помощников на Python (`python/say.py`). */
export const langEnv = (): Record<string, string> => (lang() === "ru" ? {} : { HARNESS_LANG: lang() });

function script<T>(envDir: string, args: string[]): Promise<T> {
  return new Promise((resolve, reject) => {
    execFile(
      envPython(envDir),
      ["-I", "-B", join(documentsProject(), "read_document.py"), ...args],
      {
        cwd: "/",
        env: { ...process.env, ...langEnv() },
        timeout: TIMEOUT_MS,
        killSignal: "SIGKILL",
        maxBuffer: MAX_ANSWER,
        encoding: "utf8",
      },
      (err, stdout, stderr) => {
        let answer: T & { error?: string };
        try {
          answer = JSON.parse(stdout);
        } catch {
          const e = err as (Error & { killed?: boolean; signal?: string }) | null;
          // SIGXCPU — предел процессорного времени внутри скрипта
          const slow = e?.killed || e?.signal === "SIGXCPU" || e?.signal === "SIGKILL";
          const why = slow
            ? say(
                "Документ слишком сложный: не прочитан за отведённое время.",
                "The document is too complex: it was not read in the time allowed.",
              )
            : say(
                `Не удалось прочитать документ: ${(stderr || e?.message || "нет ответа").trim().slice(-300)}`,
                `Could not read the document: ${(stderr || e?.message || "no reply").trim().slice(-300)}`,
              );
          return reject(new ToolError(why));
        }
        if (answer.error !== undefined) return reject(new ToolError(answer.error));
        resolve(answer);
      },
    );
  });
}

/** Перенос длинных строк; сканы переезжают на новые номера строк. */
function layout(answer: Answer): { answer: Answer; lines: string[]; scans: Map<number, number> } {
  const at = new Map(answer.scans ?? []);
  const scans = new Map<number, number>();
  const lines: string[] = [];
  for (const [i, line] of answer.text.split("\n").entries()) {
    const page = at.get(i);
    if (page !== undefined) scans.set(lines.length, page);
    lines.push(...wrapLine(line));
  }
  return { answer, lines, scans };
}

export interface SourceFile {
  path: string;
  shown: string;
  size: number;
  mtimeMs: number;
}

export function checkSource(file: SourceFile, envDir: string | undefined, what: string): string {
  if (!envDir || !existsSync(envPython(envDir)))
    throw new ToolError(
      say(
        `${what} не установлено. Попроси пользователя выполнить в терминале: harness docs install`,
        `${what} is not installed. Ask the user to run in the terminal: harness docs install`,
      ),
    );
  if (file.size > MAX_FILE)
    throw new ToolError(
      say(
        `Файл слишком большой: ${file.size} байт, предел ${MAX_FILE}.`,
        `The file is too large: ${file.size} bytes, the limit is ${MAX_FILE}.`,
      ),
    );
  return envDir;
}

export const NO_VISION = both("Текущая модель не видит картинок.", "The current model cannot see images.");

/** Картинка → модель (P4-03): уменьшенная копия в rawImages, в тексте — имя и размеры. */
export async function readImage(
  file: SourceFile,
  envDir: string | undefined,
  vision: boolean,
): Promise<ToolOutcome> {
  if (!vision)
    throw new ToolError(
      say(
        `${NO_VISION} Скажи об этом пользователю: нужна модель с поддержкой изображений.`,
        `${inLang(NO_VISION)} Tell the user: a model with image support is needed.`,
      ),
    );
  const env = checkSource(file, envDir, say("Чтение картинок", "Reading images"));
  const { images } = await script<{ images: PageImage[] }>(env, [file.path, "--images"]);
  const im = images[0];
  if (!im) throw new ToolError(say("Не удалось прочитать картинку.", "Could not read the image."));
  const [w, h] = im.source ?? [im.width, im.height];
  const small =
    w !== im.width || h !== im.height
      ? say(
          `, показана уменьшенной до ${im.width}×${im.height}`,
          `, shown reduced to ${im.width}×${im.height}`,
        )
      : "";
  const frames = (im.frames ?? 1) > 1 ? say(`, кадр 1 из ${im.frames}`, `, frame 1 of ${im.frames}`) : "";
  return {
    content: say(
      `[Картинка ${basename(file.path)}, ${w}×${h}${small}${frames}]`,
      `[Image ${basename(file.path)}, ${w}×${h}${small}${frames}]`,
    ),
    metadata: { path: file.shown, image: { width: w, height: h } },
    rawImages: [{ data: im.data, width: im.width, height: im.height }],
  };
}

export function wrapLine(line: string, width = WRAP): string[] {
  const out: string[] = [];
  let rest = line;
  while (rest.length > width) {
    const at = rest.lastIndexOf(" ", width);
    const cut = at > width / 2 ? at : width;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  return [...out, rest];
}

const UNITS: Record<string, string> = {
  PDF: both("страниц", "pages"),
  Excel: both("листов", "sheets"),
  PowerPoint: both("слайдов", "slides"),
};

export async function readDocument(
  file: SourceFile,
  range: { offset: number; limit: number },
  envDir: string | undefined,
  vision: boolean,
): Promise<ToolOutcome> {
  const env = checkSource(file, envDir, say("Чтение документов", "Reading documents"));
  const key = `${lang()}\0${file.path}\0${file.size}\0${file.mtimeMs}`;
  let entry = cache.get(key);
  if (!entry) {
    entry = script<Answer>(env, [file.path]).then(layout);
    cache.set(key, entry);
    // ошибку не запоминаем: окружение могли обновить
    entry.catch(() => cache.delete(key));
    for (const old of cache.keys()) {
      if (cache.size <= CACHE_SIZE) break;
      cache.delete(old);
    }
  }
  const { answer, lines, scans } = await entry;
  const total = lines.length;
  const start = range.offset;
  if (start > total)
    throw new ToolError(
      say(
        `В документе ${total} строк, offset=${start} за концом.`,
        `The document has ${total} lines, offset=${start} is past the end.`,
      ),
    );
  const width = String(Math.min(total, start + range.limit - 1)).length;
  const body: string[] = [];
  const pages: number[] = [];
  let size = 0;
  for (const [i, line] of lines.slice(start - 1, start - 1 + range.limit).entries()) {
    const row = `${String(start + i).padStart(width)}\t${line}`;
    if (body.length && size + row.length > PAGE_CHARS) break;
    const page = scans.get(start - 1 + i);
    if (page !== undefined) {
      if (vision && pages.length === MAX_IMAGES) break;
      pages.push(page);
    }
    body.push(row);
    size += row.length + 1;
  }
  const end = start + body.length - 1;
  const images =
    vision && pages.length
      ? (await script<{ images: PageImage[] }>(env, [file.path, "--images", ...pages.map(String)])).images
      : [];
  const shown = !pages.length
    ? ""
    : vision
      ? say(
          `\n[Ниже картинками — страницы: ${pages.join(", ")}]`,
          `\n[Pages as images below: ${pages.join(", ")}]`,
        )
      : say(
          `\n[Страницы ${pages.join(", ")} — сканы. ${NO_VISION}]`,
          `\n[Pages ${pages.join(", ")} are scans. ${inLang(NO_VISION)}]`,
        );
  const unit = inLang(UNITS[answer.kind] ?? "");
  const head = say(
    `[${answer.kind}${unit ? `, ${unit}: ${answer.count}` : ""}, строк текста: ${total}]`,
    `[${answer.kind}${unit ? `, ${unit}: ${answer.count}` : ""}, lines of text: ${total}]`,
  );
  const more =
    end < total
      ? say(
          `\n… показаны строки ${start}–${end} из ${total}. Дальше: offset=${end + 1}`,
          `\n… lines ${start}–${end} of ${total} are shown. To continue: offset=${end + 1}`,
        )
      : "";
  return {
    content: `${head}\n${body.join("\n")}${shown}${more}`,
    metadata: {
      path: file.shown,
      lines: total,
      from: start,
      to: end,
      document: { kind: answer.kind, count: answer.count },
    },
    ...(images.length
      ? { rawImages: images.map(({ data, width, height }) => ({ data, width, height })) }
      : {}),
  };
}

export function oldOfficeHint(path: string): string | null {
  return OLD_OFFICE.has(extname(path).toLowerCase())
    ? say(
        "Старый формат Office (.doc, .xls, .ppt) не читается. Попроси пользователя пересохранить файл в .docx, .xlsx или .pptx.",
        "The old Office format (.doc, .xls, .ppt) cannot be read. Ask the user to save the file again as .docx, .xlsx or .pptx.",
      )
    : null;
}
