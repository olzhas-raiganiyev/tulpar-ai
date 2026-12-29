// Временные папки тестов (BUG-074). Тесты создают их сотнями, и не все убирают за собой: за три дня в системной
// временной папке набиралось шесть тысяч. Здесь у прогона своя папка, и после него она удаляется целиком.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const drop = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

export default function setup() {
  // имя короткое: пути попадают в строки вывода, а те обрезаются по длине
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tt-")));
  // Папки команд агента обязаны лежать прямо в системных T и C (packages/tools/src/temp.ts), поэтому не
  // переезжают, а получают метку прогона: папки открытого приложения уборка не тронет.
  const tag = `t${randomBytes(4).toString("hex")}`;
  process.env.HARNESS_TEMP_TAG = tag;
  // docs-kit сам проверяет, что просмотр не оставил папок в T: ему она нужна настоящая
  const docsKit = process.argv.some((a) => a.includes("docs-kit")) && !process.argv.includes("--exclude");
  if (!docsKit) process.env.TMPDIR = root;
  return () => {
    drop(root);
    if (process.platform !== "darwin") return;
    for (const name of ["DARWIN_USER_TEMP_DIR", "DARWIN_USER_CACHE_DIR"]) {
      const base = execFileSync("/usr/bin/getconf", [name], { encoding: "utf8" }).trim();
      for (const d of readdirSync(base)) if (d.startsWith(`harness-bash-${tag}-`)) drop(join(base, d));
    }
  };
}
