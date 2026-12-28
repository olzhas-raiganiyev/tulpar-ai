import { writeFile as fsWrite, mkdir, readFile, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { both, say } from "@harness/protocol/lang";
import { z } from "zod";
import { defineTool } from "../define.js";
import { countLines, unifiedDiff } from "../diff.js";
import { ToolError } from "../types.js";

export const writeFile = defineTool({
  name: "write_file",
  description: both(
    "Создать файл или перезаписать его целиком (папки создаются сами). Для точечной правки существующего файла используй edit_file. " +
      'Пример: {"path": "/ws/notes/todo.md", "content": "# План\\n- шаг 1\\n"}',
    'Create a file or overwrite it completely (folders are created automatically). To edit a place in an existing file use edit_file. Example: {"path": "/ws/notes/todo.md", "content": "# Plan\\n- step 1\\n"}',
  ),
  params: z
    .object({
      path: z.string().describe(both("Абсолютный путь к файлу", "Absolute path to the file")),
      content: z.string().describe(both("Полное новое содержимое", "The full new contents")),
    })
    .strict(),
  example: { path: "/ws/notes/todo.md", content: both("# План\n", "# Plan\n") },
  async run(args, env) {
    const path = await env.ws.resolve(args.path, "write");
    const st = await stat(path).catch(() => null);
    if (st?.isDirectory())
      throw new ToolError(say(`${args.path} — папка, а не файл.`, `${args.path} is a folder, not a file.`));
    const before = st ? await readFile(path, "utf8") : null;
    await mkdir(dirname(path), { recursive: true });
    await fsWrite(path, args.content, "utf8");
    const shown = env.ws.show(path);
    const lines = countLines(args.content);
    const diff = unifiedDiff(env.ws.rel(path), before ?? "", args.content);
    return {
      content:
        before === null
          ? say(`Создан ${shown} (${lines} строк)`, `Created ${shown} (${lines} lines)`)
          : say(`Перезаписан ${shown} (${lines} строк)`, `Overwritten ${shown} (${lines} lines)`),
      metadata: { path: shown, lines, created: before === null },
      fileChanges:
        before === args.content ? [] : [{ path: shown, kind: before === null ? "create" : "modify", diff }],
    };
  },
});
