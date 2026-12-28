import { execFile } from "node:child_process";
import { constants, existsSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { inLang, say } from "@harness/protocol/lang";
import {
  checkSource,
  documentsProject,
  envPython,
  MAX_IMAGES,
  NO_VISION,
  type PageImage,
  shellQuote,
} from "./documents.js";
import { convertOffice, findSoffice, withCopy } from "./office.js";
import type { Sandbox } from "./sandbox.js";
import { ToolError, type ToolOutcome } from "./types.js";
import type { Workspace } from "./workspace.js";

/**
 * Документ глазами читателя (P4-04, D-073): страницы картинками, чтобы агент проверил оформление.
 * PDF рисуем сами; Office переводит в PDF LibreOffice, без него первую страницу даёт Quick Look.
 * Каждый просмотр — в своей временной папке: ни агент, ни другой документ в неё не попадут.
 */
const QUICKLOOK_MS = 30_000;
const RENDER_MS = 90_000;
const SIDE = 1536;

export interface ViewOptions {
  ws: Workspace;
  sandbox: Sandbox;
  signal: AbortSignal;
  documentsEnv?: string;
  vision?: boolean;
  soffice?: string | null;
}

export async function viewDocument(raw: string, first: number, o: ViewOptions): Promise<ToolOutcome> {
  if (o.vision === false)
    throw new ToolError(
      say(
        `${NO_VISION} Проверь документ без view: текст и структура читаются.`,
        `${inLang(NO_VISION)} Check the document without view: the text and the structure can be read.`,
      ),
    );
  const path = await o.ws.resolve(raw, "read");
  const st = await stat(path).catch(() => null);
  if (!st?.isFile())
    throw new ToolError(
      say(
        `Файл не найден: ${raw}. Найди его через glob или list_dir.`,
        `File not found: ${raw}. Find it with glob or list_dir.`,
      ),
    );
  const shown = o.ws.show(path);
  const env = checkSource(
    { path, shown, size: st.size, mtimeMs: st.mtimeMs },
    o.documentsEnv,
    say("Просмотр документов", "Viewing documents"),
  );

  const read = [o.ws.root, path];
  return await withCopy(path, { shown, sandbox: o.sandbox, signal: o.signal, read }, async (copy) => {
    const { source, dir, run } = copy;
    let page = source;
    let firstOnly = false;
    let why = "";
    if (extname(source) !== ".pdf") {
      const soffice = findSoffice(o.soffice);
      const pdf = soffice && (await convertOffice(copy, soffice, "pdf"));
      if (pdf) page = pdf;
      else {
        firstOnly = true;
        why = soffice
          ? say("LibreOffice не смог открыть файл", "LibreOffice could not open the file")
          : say("Без LibreOffice", "Without LibreOffice");
        page = await quickLook(source, dir, o.signal);
      }
    }
    if (firstOnly && first > 1)
      throw new ToolError(
        say(
          `${why}: видна только первая страница. Остальное проверь по тексту: read_file без view.`,
          `${why}: only the first page is visible. Check the rest by the text: read_file without view.`,
        ),
      );

    const answer = join(dir, "answer.json");
    const script = join(documentsProject(), "read_document.py");
    const r = await run(
      `${[envPython(env), "-I", "-B", script, page, "--view", String(first), String(MAX_IMAGES)].map(shellQuote).join(" ")} > ${shellQuote(answer)}`,
      RENDER_MS,
      [env, documentsProject()],
    );
    const { images, total, error } = await readAnswer<{
      images?: PageImage[];
      total?: number | null;
    }>(answer, r.output, say("показать документ", "show the document"));
    if (error !== undefined) throw new ToolError(error);
    if (!images?.length) throw new ToolError(say("В документе нет страниц.", "The document has no pages."));
    const last = first + images.length - 1;
    const pages =
      images.length > 1
        ? say(`страницы ${first}–${last}`, `pages ${first}–${last}`)
        : say(`страница ${first}`, `page ${first}`);
    const head = firstOnly
      ? say(
          `[${basename(path)}: первая страница, вид приблизительный: рамки таблиц, шрифты и размеры могут отличаться от Word, Excel и PowerPoint, по ним файл не правь. ${why}: остальные страницы не показать]`,
          `[${basename(path)}: the first page, the look is approximate: table borders, fonts and sizes may differ from Word, Excel and PowerPoint, do not correct the file by it. ${why}: the other pages cannot be shown]`,
        )
      : say(`[${basename(path)}: ${pages} из ${total}]`, `[${basename(path)}: ${pages} of ${total}]`);
    const more =
      total && last < total
        ? say(`\n… Дальше: view: true, offset=${last + 1}`, `\n… To continue: view: true, offset=${last + 1}`)
        : "";
    return {
      content: head + more,
      metadata: { path: shown, view: { from: first, to: last, total: firstOnly ? null : total } },
      rawImages: images.map(({ data, width, height }) => ({ data, width, height })),
    };
  });
}

/** Quick Look включает собственную песочницу macOS и внутри нашей не стартует; получает только копию файла. */
function quickLook(source: string, out: string, signal: AbortSignal): Promise<string> {
  const png = join(out, `${basename(source)}.png`);
  return new Promise((resolve, reject) => {
    execFile(
      "/usr/bin/qlmanage",
      ["-t", "-s", String(SIDE), "-o", out, source],
      { cwd: "/", timeout: QUICKLOOK_MS, killSignal: "SIGKILL", signal },
      () => {
        if (signal.aborted) reject(signal.reason);
        else if (existsSync(png)) resolve(png);
        else
          reject(
            new ToolError(
              say(
                "Не удалось показать документ картинкой: нужен LibreOffice. Проверь содержимое через read_file без view.",
                "Could not show the document as an image: LibreOffice is needed. Check the contents with read_file without view.",
              ),
            ),
          );
      },
    );
  });
}

/** Ответ скрипта из временной папки. */
export async function readAnswer<T>(
  file: string,
  output: string,
  what: string,
): Promise<T & { error?: string }> {
  try {
    // файл писал разбор чужого документа: ссылку вместо него не открываем
    const fh = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      return JSON.parse(await fh.readFile("utf8"));
    } finally {
      await fh.close();
    }
  } catch {
    throw new ToolError(
      say(
        `Не удалось ${what}: ${output.trim().slice(-300) || "нет ответа"}`,
        `Could not ${what}: ${output.trim().slice(-300) || "no reply"}`,
      ),
    );
  }
}
