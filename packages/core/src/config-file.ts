import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

type Fields = Record<string, unknown>;

/** Раздел настроек; там что-то другое — пустой. */
export const fields = (v: unknown): Fields =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {};

/** `config.json` целиком; нет файла или он битый — пусто, то есть начальные значения. */
export function readConfig(path: string): Fields {
  try {
    return fields(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return {};
  }
}

/** Поменять часть `config.json`. В файле ещё и разрешения, поэтому битый не перезаписываем. */
export function updateConfig(path: string, next: (cfg: Fields) => Fields): void {
  let cfg: Fields;
  try {
    cfg = fields(JSON.parse((existsSync(path) && readFileSync(path, "utf8").trim()) || "{}"));
  } catch {
    throw new Error(`Файл ${path} повреждён: исправь его, потом повтори`);
  }
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(next(cfg), null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}
