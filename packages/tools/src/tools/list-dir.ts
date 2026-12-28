import { readdir, stat } from "node:fs/promises";
import { both, say } from "@harness/protocol/lang";
import { z } from "zod";
import { defineTool } from "../define.js";
import { ToolError } from "../types.js";

const MAX_ENTRIES = 500;

export const listDir = defineTool({
  name: "list_dir",
  description: both(
    "Показать содержимое папки: папки с «/» на конце, ссылки с «@». Не рекурсивно; для поиска по дереву — glob. " +
      'Пример: {"path": "/ws/src"}',
    'Show the contents of a folder: folders end with “/”, links with “@”. Not recursive; to search the tree use glob. Example: {"path": "/ws/src"}',
  ),
  params: z
    .object({ path: z.string().describe(both("Абсолютный путь к папке", "Absolute path to the folder")) })
    .strict(),
  example: { path: "/ws/src" },
  async run(args, env) {
    const path = await env.ws.resolve(args.path, "read");
    const st = await stat(path).catch(() => null);
    if (!st) throw new ToolError(say(`Папка не найдена: ${args.path}`, `Folder not found: ${args.path}`));
    if (!st.isDirectory())
      throw new ToolError(
        say(`${args.path} — файл. Используй read_file.`, `${args.path} is a file. Use read_file.`),
      );
    const entries = (await readdir(path, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const shown = entries.slice(0, MAX_ENTRIES).map((e) => {
      if (e.isDirectory()) return `${e.name}/`;
      if (e.isSymbolicLink()) return `${e.name}@`;
      return e.name;
    });
    const more =
      entries.length > MAX_ENTRIES
        ? say(`\n… ещё ${entries.length - MAX_ENTRIES}`, `\n… ${entries.length - MAX_ENTRIES} more`)
        : "";
    return {
      content: shown.length ? shown.join("\n") + more : say("(пусто)", "(empty)"),
      metadata: { path: env.ws.show(path), entries: entries.length },
    };
  },
});
