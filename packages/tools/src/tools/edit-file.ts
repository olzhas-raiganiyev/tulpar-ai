import { readFile, writeFile } from "node:fs/promises";
import { both, say } from "@harness/protocol/lang";
import { z } from "zod";
import { defineTool } from "../define.js";
import { unifiedDiff } from "../diff.js";
import { ToolError } from "../types.js";

function lineOf(text: string, index: number): number {
  let n = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

function positions(text: string, needle: string): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}

/** Фрагмент вокруг правки с номерами строк — модель видит результат без лишнего read_file. */
function snippet(text: string, fromLine: number, toLine: number): string {
  const lines = text.split("\n");
  const a = Math.max(1, fromLine - 2);
  const b = Math.min(lines.length, toLine + 2);
  const width = String(b).length;
  return lines
    .slice(a - 1, b)
    .map((l, i) => `${String(a + i).padStart(width)}\t${l}`)
    .join("\n");
}

export const editFile = defineTool({
  name: "edit_file",
  description: both(
    "Заменить в файле точный фрагмент old_text на new_text. Фрагмент должен встречаться ровно один раз — " +
      "скопируй его из read_file с отступами, без номеров строк. replace_all: true заменяет все вхождения. " +
      'Пример: {"path": "/ws/app.py", "old_text": "    return a - b", "new_text": "    return a + b"}',
    'Replace the exact fragment old_text with new_text in a file. The fragment must occur exactly once; copy it from read_file with the indentation, without line numbers. replace_all: true replaces every occurrence. Example: {"path": "/ws/app.py", "old_text": "    return a - b", "new_text": "    return a + b"}',
  ),
  params: z
    .object({
      path: z.string().describe(both("Абсолютный путь к файлу", "Absolute path to the file")),
      old_text: z
        .string()
        .describe(both("Точный фрагмент, который заменить", "The exact fragment to replace")),
      new_text: z.string().describe(both("Чем заменить", "What to replace it with")),
      replace_all: z
        .boolean()
        .optional()
        .describe(both("Заменить все вхождения", "Replace every occurrence")),
    })
    .strict(),
  example: { path: "/ws/app.py", old_text: "    return a - b", new_text: "    return a + b" },
  async run(args, env) {
    const path = await env.ws.resolve(args.path, "write");
    const before = await readFile(path, "utf8").catch(() => {
      throw new ToolError(
        say(
          `Файл не найден: ${args.path}. Новый файл создают через write_file.`,
          `File not found: ${args.path}. Create a new file with write_file.`,
        ),
      );
    });
    if (args.old_text === "")
      throw new ToolError(
        say(
          "old_text пустой. Для нового файла используй write_file.",
          "old_text is empty. For a new file use write_file.",
        ),
      );
    if (args.old_text === args.new_text)
      throw new ToolError(
        say(
          "old_text и new_text совпадают — менять нечего.",
          "old_text and new_text are the same, there is nothing to change.",
        ),
      );
    const hits = positions(before, args.old_text);
    if (hits.length === 0) {
      const trimmed = args.old_text.trim();
      const hint =
        trimmed && before.includes(trimmed)
          ? say(
              `Без учёта отступов фрагмент есть на строке ${lineOf(before, before.indexOf(trimmed))} — проверь пробелы и табы.`,
              `Ignoring the indentation, the fragment is on line ${lineOf(before, before.indexOf(trimmed))}; check the spaces and tabs.`,
            )
          : say(
              "Прочитай файл через read_file и скопируй фрагмент точно.",
              "Read the file with read_file and copy the fragment exactly.",
            );
      throw new ToolError(
        say(`old_text не найден в ${args.path}. ${hint}`, `old_text not found in ${args.path}. ${hint}`),
      );
    }
    if (hits.length > 1 && !args.replace_all) {
      const lines = hits.slice(0, 5).map((i) => lineOf(before, i));
      throw new ToolError(
        say(
          `old_text найден ${hits.length} раз (строки ${lines.join(", ")}). Добавь соседние строки для однозначности или передай replace_all: true.`,
          `old_text found ${hits.length} times (lines ${lines.join(", ")}). Add neighbouring lines to make it unique or pass replace_all: true.`,
        ),
      );
    }
    const after = args.replace_all
      ? before.split(args.old_text).join(args.new_text)
      : before.replace(args.old_text, () => args.new_text);
    await writeFile(path, after, "utf8");
    const first = lineOf(after, hits[0] ?? 0);
    const last = first + args.new_text.split("\n").length - 1;
    const shown = env.ws.show(path);
    return {
      content: say(
        `Изменено ${shown} (замен: ${args.replace_all ? hits.length : 1}). Фрагмент после правки:\n${snippet(after, first, last)}`,
        `Changed ${shown} (replacements: ${args.replace_all ? hits.length : 1}). The fragment after the edit:\n${snippet(after, first, last)}`,
      ),
      metadata: { path: shown, replacements: args.replace_all ? hits.length : 1 },
      fileChanges: [{ path: shown, kind: "modify", diff: unifiedDiff(env.ws.rel(path), before, after) }],
    };
  },
});
