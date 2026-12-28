import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { chmod, copyFile, mkdir, realpath, rm, stat } from "node:fs/promises";
import { basename, isAbsolute, join, sep } from "node:path";
import { say } from "@harness/protocol";

/**
 * Вложения сообщения (P4-07, D-076). Файл из рабочей папки остаётся на месте. Файл снаружи демон
 * копирует в свою папку: агенту доступна только копия и только на чтение, а не «Загрузки» целиком.
 * На APFS копия не занимает места, пока оригинал не изменится.
 */
export const MAX_ATTACHMENTS = 20;
const MAX_BYTES = 4 * 1024 ** 3;
/** Папка одного вложения: `<папка демона>/attachments/att_<12 hex>/<имя файла>`. */
const STORED = /\/attachments\/att_[0-9a-f]{12}\/[^/]+$/;

export const isStoredAttachment = (path: string): boolean => STORED.test(path);

export class AttachmentError extends Error {}

export class Attachments {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  /** Пути, которые увидит агент, в том же порядке. Не вышло с одним файлом — не остаётся ни одной копии. */
  async take(paths: string[], cwd: string): Promise<string[]> {
    const unique = [...new Set(paths)];
    if (unique.length > MAX_ATTACHMENTS)
      throw new AttachmentError(
        say(
          `Вложений ${unique.length}, а можно не больше ${MAX_ATTACHMENTS}.`,
          `${unique.length} attachments, and the limit is ${MAX_ATTACHMENTS}.`,
        ),
      );
    const roots = await Promise.all([cwd, this.dir].map((d) => realpath(d).catch(() => d)));
    const made: string[] = [];
    try {
      const out: string[] = [];
      for (const path of unique) out.push(await this.one(path, roots, made));
      return out;
    } catch (e) {
      await Promise.all(made.map((d) => rm(d, { recursive: true, force: true })));
      throw e;
    }
  }

  private async one(path: string, roots: string[], made: string[]): Promise<string> {
    const name = cleanName(basename(path));
    const real = isAbsolute(path) ? await realpath(path).catch(() => null) : null;
    if (!real) throw new AttachmentError(say(`Файл не найден: ${name}`, `File not found: ${name}`));
    const st = await stat(real);
    if (st.isDirectory())
      throw new AttachmentError(
        say(
          `«${name}» — папка. Вложить можно только файлы, а папку открой как рабочую в новом треде.`,
          `“${name}” is a folder. Only files can be attached; open the folder as the working folder of a new chat.`,
        ),
      );
    if (!st.isFile())
      throw new AttachmentError(say(`«${name}» — не обычный файл.`, `“${name}” is not a regular file.`));
    // путь попадает в сообщение модели строкой: с переводом строки внутри он притворился бы текстом
    if (roots.some((r) => real.startsWith(r + sep)) && !hasControl(path)) return path;
    if (st.size > MAX_BYTES)
      throw new AttachmentError(say(`«${name}» больше 4 ГБ.`, `“${name}” is larger than 4 GB.`));
    const dir = join(this.dir, `att_${randomBytes(6).toString("hex")}`);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    made.push(dir);
    const file = join(dir, name);
    try {
      await copyFile(real, file, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
      await chmod(file, 0o600);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      throw new AttachmentError(
        code === "EACCES" || code === "EPERM"
          ? say(
              `Нет доступа к файлу «${name}». Разреши его приложению в Системных настройках → Конфиденциальность.`,
              `No access to the file “${name}”. Allow it for the app in System Settings → Privacy & Security.`,
            )
          : say(
              `Не удалось скопировать «${name}»: ${(e as Error).message}`,
              `Could not copy “${name}”: ${(e as Error).message}`,
            ),
      );
    }
    return file;
  }
}

const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const hasControl = (s: string) => s.search(CONTROL) >= 0;
const cleanName = (name: string) => name.normalize("NFC").replace(CONTROL, "_");
