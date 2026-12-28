import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { both, say } from "@harness/protocol/lang";
import { z } from "zod";
import { defineTool } from "../define.js";
import { ToolError } from "../types.js";

const MAX_LINES = 300;
const RG_CANDIDATES = ["/opt/homebrew/bin/rg", "/usr/local/bin/rg", "/usr/bin/rg"];
const SKIP_DIRS = ["node_modules", ".git", ".venv", "__pycache__", "dist", ".turbo"];

/**
 * ripgrep, если установлен (быстрее, учитывает .gitignore); иначе системный grep -rE.
 * Ищем по абсолютным путям, а не через PATH: в shell `rg` бывает функцией, а не программой (BUG-009).
 */
export function findRipgrep(): string | null {
  return RG_CANDIDATES.find((p) => existsSync(p)) ?? null;
}

interface Run {
  code: number;
  out: string;
  err: string;
}

function exec(file: string, args: string[], cwd: string, signal: AbortSignal): Promise<Run> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { cwd, signal, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error && error.name === "AbortError") {
          reject(error);
          return;
        }
        if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
          reject(
            new ToolError(
              say(`Не найдена программа поиска ${file}`, `The search program ${file} was not found`),
            ),
          );
          return;
        }
        const code = typeof error?.code === "number" ? error.code : error ? 2 : 0;
        resolve({ code, out: stdout, err: stderr });
      },
    );
  });
}

export const grep = defineTool({
  name: "grep",
  description: both(
    "Искать регулярное выражение в содержимом файлов (рекурсивно, без node_modules/.git). Вывод: путь:строка:текст. " +
      'Пример: {"pattern": "def main"}. Пример с фильтром: {"pattern": "TODO", "path": "/ws/src", "include": "*.ts", "ignore_case": true}',
    'Search file contents with a regular expression (recursively, without node_modules/.git). Output: path:line:text. Example: {"pattern": "def main"}. Example with a filter: {"pattern": "TODO", "path": "/ws/src", "include": "*.ts", "ignore_case": true}',
  ),
  params: z
    .object({
      pattern: z.string().min(1).describe(both("Регулярное выражение", "Regular expression")),
      path: z
        .string()
        .optional()
        .describe(
          both("Файл или папка, по умолчанию рабочая", "File or folder, the working folder by default"),
        ),
      include: z
        .string()
        .optional()
        .describe(both("Маска файлов, например *.py", "File pattern, for example *.py")),
      ignore_case: z.boolean().optional().describe(both("Без учёта регистра", "Ignore case")),
    })
    .strict(),
  example: { pattern: "def main", path: "/ws" },
  async run(args, env) {
    const target = await env.ws.resolve(args.path ?? env.ws.root, "read");
    const rg = findRipgrep();
    let r: Run;
    if (rg) {
      const a = ["-n", "--no-heading", "--color", "never", "--max-columns", "300", "--max-columns-preview"];
      if (args.ignore_case) a.push("-i");
      if (args.include) a.push("-g", args.include);
      for (const d of SKIP_DIRS) a.push("-g", `!${d}`);
      a.push("-e", args.pattern, "--", target);
      r = await exec(rg, a, env.ws.root, env.signal);
    } else {
      const a = ["-rnIE", "--color=never"];
      if (args.ignore_case) a.push("-i");
      if (args.include) a.push(`--include=${args.include}`);
      for (const d of SKIP_DIRS) a.push(`--exclude-dir=${d}`);
      a.push("-e", args.pattern, "--", target);
      r = await exec("/usr/bin/grep", a, env.ws.root, env.signal);
    }
    if (r.code === 1)
      return {
        content: say("(совпадений нет)", "(no matches)"),
        metadata: { matches: 0, engine: rg ? "rg" : "grep" },
      };
    if (r.code !== 0)
      throw new ToolError(
        say(
          `grep: ${r.err.trim() || `код ${r.code}`}. Проверь регулярное выражение.`,
          `grep: ${r.err.trim() || `code ${r.code}`}. Check the regular expression.`,
        ),
      );
    const root = env.ws.root;
    const lines = r.out
      .split("\n")
      .filter(Boolean)
      .map((l) => (l.startsWith(root) ? env.ws.show(root) + l.slice(root.length) : l))
      .map((l) => (l.length > 400 ? `${l.slice(0, 400)}…` : l))
      .sort();
    const more =
      lines.length > MAX_LINES
        ? say(
            `\n… ещё ${lines.length - MAX_LINES} совпадений, сузь запрос`,
            `\n… ${lines.length - MAX_LINES} more matches, narrow the query`,
          )
        : "";
    return {
      content: lines.slice(0, MAX_LINES).join("\n") + more,
      metadata: { matches: lines.length, engine: rg ? "rg" : "grep" },
    };
  },
});
