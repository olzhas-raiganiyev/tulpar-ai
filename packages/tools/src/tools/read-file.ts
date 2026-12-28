import { open, stat } from "node:fs/promises";
import { both, say } from "@harness/protocol/lang";
import { z } from "zod";
import { defineTool } from "../define.js";
import { isDocument, isImage, oldOfficeHint, readDocument, readImage } from "../documents.js";
import { ToolError } from "../types.js";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_LINE = 500;

export const readFile = defineTool({
  name: "read_file",
  description: both(
    "Прочитать файл: текст, PDF, Word (docx), Excel (xlsx), PowerPoint (pptx), картинку (png, jpg, heic), звук (m4a, mp3, wav), видео (mp4, mov). " +
      "Возвращает строки с номерами, картинку и скан — изображением, звук — расшифровкой речи с метками времени, видео — расшифровкой и главными кадрами; " +
      "длинный файл читай частями через offset/limit. " +
      "view: true — страницы PDF, Word, Excel и PowerPoint картинками: проверить, как выглядит документ. " +
      'Пример: {"path": "/ws/src/app.py"}. Пример с диапазоном: {"path": "/ws/src/app.py", "offset": 201, "limit": 100}',
    'Read a file: text, PDF, Word (docx), Excel (xlsx), PowerPoint (pptx), image (png, jpg, heic), audio (m4a, mp3, wav), video (mp4, mov). Returns lines with numbers, an image or a scan as a picture, audio as a speech transcript with timestamps, video as a transcript and key frames; read a long file in parts with offset/limit. view: true shows pages of PDF, Word, Excel and PowerPoint as pictures: to check how the document looks. Example: {"path": "/ws/src/app.py"}. Example with a range: {"path": "/ws/src/app.py", "offset": 201, "limit": 100}',
  ),
  params: z
    .object({
      path: z.string().describe(both("Абсолютный путь к файлу", "Absolute path to the file")),
      offset: z
        .number()
        .int()
        .min(1)
        .default(1)
        .describe(both("С какой строки (с 1)", "The line to start from (from 1)")),
      limit: z.number().int().min(1).max(2000).default(250).describe(both("Сколько строк", "How many lines")),
      view: z
        .boolean()
        .default(false)
        .describe(
          both(
            "Документ картинками; offset — с какой страницы",
            "The document as pictures; offset is the page to start from",
          ),
        ),
    })
    .strict(),
  example: { path: "/ws/src/app.py", offset: 1, limit: 250 },
  async run(args, env) {
    const path = await env.ws.resolve(args.path, "read");
    const st = await stat(path).catch(() => null);
    if (!st)
      throw new ToolError(
        say(
          `Файл не найден: ${args.path}. Найди его через glob или list_dir.`,
          `File not found: ${args.path}. Find it with glob or list_dir.`,
        ),
      );
    if (st.isDirectory())
      throw new ToolError(
        say(`${args.path} — папка. Используй list_dir.`, `${args.path} is a folder. Use list_dir.`),
      );
    const source = { path, shown: env.ws.show(path), size: st.size, mtimeMs: st.mtimeMs };
    const vision = env.vision ?? true;
    if (isDocument(path)) return readDocument(source, args, env.documentsEnv, vision);
    if (isImage(path)) return readImage(source, env.documentsEnv, vision);
    const old = oldOfficeHint(path);
    if (old) throw new ToolError(old);
    if (st.size > MAX_BYTES)
      throw new ToolError(
        say(
          `Файл слишком большой (${st.size} байт). Ищи нужное через grep.`,
          `The file is too large (${st.size} bytes). Search for what you need with grep.`,
        ),
      );
    const fh = await open(path, "r");
    let buf: Buffer;
    try {
      buf = await fh.readFile();
    } finally {
      await fh.close();
    }
    if (buf.subarray(0, 8192).includes(0)) {
      return {
        content: say(
          `Бинарный файл (${st.size} байт), текстом не читается.`,
          `A binary file (${st.size} bytes), it cannot be read as text.`,
        ),
        metadata: { path: env.ws.show(path), binary: true, bytes: st.size },
      };
    }
    const text = buf.toString("utf8");
    if (text === "")
      return {
        content: say("(пустой файл)", "(empty file)"),
        metadata: { path: env.ws.show(path), lines: 0 },
      };
    const lines = text.split("\n");
    if (text.endsWith("\n")) lines.pop();
    const total = lines.length;
    if (args.offset > total) {
      throw new ToolError(
        say(
          `В файле ${total} строк, offset=${args.offset} за концом.`,
          `The file has ${total} lines, offset=${args.offset} is past the end.`,
        ),
      );
    }
    const start = args.offset;
    const end = Math.min(total, start + args.limit - 1);
    const width = String(end).length;
    const body = lines
      .slice(start - 1, end)
      .map((l, i) => {
        const line =
          l.length > MAX_LINE
            ? say(
                `${l.slice(0, MAX_LINE)}… [строка обрезана, ${l.length} символов]`,
                `${l.slice(0, MAX_LINE)}… [the line is cut, ${l.length} characters]`,
              )
            : l;
        return `${String(start + i).padStart(width)}\t${line}`;
      })
      .join("\n");
    const more =
      end < total
        ? say(
            `\n… показаны строки ${start}–${end} из ${total}. Дальше: offset=${end + 1}`,
            `\n… lines ${start}–${end} of ${total} are shown. To continue: offset=${end + 1}`,
          )
        : "";
    return {
      content: body + more,
      metadata: { path: env.ws.show(path), lines: total, from: start, to: end },
    };
  },
});
