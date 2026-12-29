import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { ToolSchema } from "@harness/model";
import { both, inLang, lang, say } from "@harness/protocol";
import { fields as object, readConfig, updateConfig } from "./config-file.js";
import { compactionView } from "./history.js";
import { type MemoryLedger, readRaw, redoChange, undoChange, writeLedgered } from "./ledger-file.js";
import type { MemoryOrigin, MemoryRef } from "./memory.js";
import { scanMemoryText } from "./memory-scan.js";
import type { HistoryEntry, MemoryLedgerEntry } from "./store/store.js";

/**
 * Навыки (P3-05, D-066): папка с файлом SKILL.md в формате открытого стандарта Agent Skills
 * (agentskills.io). В префиксе треда — только «имя: описание», тело модель открывает сама.
 * Свои навыки (`~/.harness/skills`) агент пишет через skill_manage, навыки проекта
 * (`<папка>/.harness/skills`) только читает: `.harness` закрыта для записи песочницей.
 * Встроенные (docx, xlsx, pptx, pdf; P4-04, D-073) лежат рядом с пакетом, тоже только чтение.
 * У каждого навыка есть выключатель (S-01, D-103): выключенный модель не видит и открыть не может.
 */

export const SKILL_VIEW = "skill_view";
export const SKILL_MANAGE = "skill_manage";
export const SKILLS_HEADER = both("# Навыки", "# Skills");
export const SKILLS_UPDATE_HEADER = both("[Навыки обновились]", "[Skills have been updated]");

const FILE = "SKILL.md";
/** Перевод встроенного навыка (P7-05): лежит рядом, для модели это тот же навык и тот же путь. */
const FILE_EN = "SKILL.en.md";
const MAX_NAME = 64;
const MAX_DESCRIPTION = 1024;
/** Описание в навыке, который пишет агент: список лежит в префиксе каждого треда. */
const MAX_OWN_DESCRIPTION = 300;
const MAX_FILE = 20_000;
/** Правок навыков за годы наберутся сотни: журнал нужен весь. */
const LOG_ALL = 10_000;
/** Список в префиксе: дальше — только имена. */
const MAX_LIST = 3_000;
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Встроенные навыки, включённые сразу; остальные человек включает под задачу. */
const ON_AT_START = new Set(["docx", "pdf", "pptx", "xlsx"]);

export interface SkillsOptions {
  /** Папка своих навыков; агент пишет только сюда. */
  dir: string;
  /** Папка встроенных навыков; без неё — только свои и проектные. */
  builtin?: string;
  /** `config.json`: здесь живут выключатели, `{"skills": {"use": {"research": true}}}`. Без него — только начальные. */
  config?: string;
  /** Встроенные навыки, включённые сразу сверх обычных: для замеров. */
  on?: readonly string[];
}

/** Встроенные навыки: рядом с пакетом, а в собранном приложении — рядом с бандлом. */
export function builtinSkillsDir(): string {
  for (const rel of ["../skills/", "./skills/"]) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(join(dir, "docx", FILE))) return resolve(dir);
  }
  throw new Error(
    say(
      "Нет встроенных навыков (skills/docx/SKILL.md)",
      "The built-in skills are missing (skills/docx/SKILL.md)",
    ),
  );
}

/** Добавить встроенные навыки: демон, `harness run` и evals. */
export const withBuiltinSkills = (
  o: SkillsOptions | false,
  extra: Pick<SkillsOptions, "config" | "on"> = {},
): SkillsOptions | false => o && { ...o, ...extra, builtin: builtinSkillsDir() };

/** Настройки из `config.json`: `{"skills": {"enabled": false}}`. */
export function loadSkillsOptions(home: string): SkillsOptions | false {
  try {
    const v = JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as {
      skills?: { enabled?: unknown };
    } | null;
    if (v?.skills?.enabled === false) return false;
  } catch {
    // нет файла или битый — настройки по умолчанию
  }
  return { dir: join(home, "skills") };
}

export interface Skill {
  name: string;
  description: string;
  /** Абсолютный путь SKILL.md. */
  path: string;
  source: "user" | "builtin" | "project";
  /** SHA-256 строки списка: правка тела дельту в открытых тредах не создаёт. */
  sha256: string;
  /** Включён: модель видит его в списке. */
  on: boolean;
}

export interface SkillResult {
  content: string;
  isError: boolean;
  /** Навык после записи: его имя и описание модель знает из своего вызова. */
  skill?: MemoryRef;
  change?: number;
}

const fail = (content: string): SkillResult => ({ content, isError: true });

/** Значение YAML в одну строку: кавычки, блоки `>` и `|`, продолжение с отступом. */
function scalar(first: string, rest: string[]): string {
  const block = /^[>|][+-]?$/.test(first);
  const text = [block ? "" : first, ...rest.map((l) => l.trim())].filter(Boolean).join(" ").trim();
  if (block) return text;
  if (/^"[\s\S]*"$/.test(text)) {
    try {
      return String(JSON.parse(text));
    } catch {
      return text.slice(1, -1);
    }
  }
  if (/^'[\s\S]*'$/.test(text)) return text.slice(1, -1).replaceAll("''", "'");
  return text.replace(/\s+#.*$/, "");
}

/** Разобрать SKILL.md; строка — чем файл не подходит. Из frontmatter нужны только name и description. */
export function parseSkill(text: string): { name: string; description: string; body: string } | string {
  const m = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (!m)
    return say(
      "нет frontmatter: файл должен начинаться с блока --- name, description ---",
      "no frontmatter: the file must start with a --- name, description --- block",
    );
  const fields = new Map<string, string>();
  const lines = (m[1] ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z][\w-]*):(?:[ \t]+(.*))?$/.exec(lines[i] ?? "");
    if (!kv) {
      if (/^\s*(#.*)?$/.test(lines[i] ?? "")) continue;
      return say(
        `строка frontmatter не разобрана: «${(lines[i] ?? "").slice(0, 60)}»`,
        `frontmatter line not understood: “${(lines[i] ?? "").slice(0, 60)}”`,
      );
    }
    const rest: string[] = [];
    while (i + 1 < lines.length && /^(\s+\S|\s*$|- )/.test(lines[i + 1] ?? "")) rest.push(lines[++i] ?? "");
    fields.set(kv[1] ?? "", scalar((kv[2] ?? "").trim(), rest));
  }
  const name = fields.get("name") ?? "";
  const description = (fields.get("description") ?? "").replace(/\s+/g, " ").trim();
  if (!NAME.test(name) || name.length > MAX_NAME)
    return say(
      `name «${name.slice(0, 80)}»: нужны строчные латинские буквы, цифры и дефисы, до ${MAX_NAME} символов`,
      `name “${name.slice(0, 80)}”: use lowercase Latin letters, digits and hyphens, up to ${MAX_NAME} characters`,
    );
  if (!description)
    return say(
      "нет description: одна фраза, что делает навык и когда его открывать",
      "no description: one phrase about what the skill does and when to open it",
    );
  if (description.length > MAX_DESCRIPTION)
    return say(
      `description длиннее ${MAX_DESCRIPTION} символов`,
      `description is longer than ${MAX_DESCRIPTION} characters`,
    );
  const body = (m[2] ?? "").trim();
  return body
    ? { name, description, body }
    : say("нет тела навыка после frontmatter", "the skill has no body after the frontmatter");
}

const inside = (path: string, root: string) => path === root || path.startsWith(root + sep);

/** Настоящий путь внутри root; null — нет файла или ссылка ведёт наружу. */
function contained(path: string, root: string): string | null {
  try {
    const real = realpathSync(path);
    return inside(real, realpathSync(root)) ? real : null;
  } catch {
    return null;
  }
}

export class SkillStore {
  readonly dir: string;
  private readonly builtin: string | undefined;
  private readonly config: string | undefined;
  private readonly extra: ReadonlySet<string>;
  private readonly ledger: MemoryLedger | undefined;

  constructor(opts: SkillsOptions, ledger?: MemoryLedger) {
    this.dir = opts.dir;
    this.builtin = opts.builtin;
    this.config = opts.config;
    this.extra = new Set(opts.on);
    this.ledger = ledger;
  }

  /** Включённые навыки: только их видит модель. */
  list(cwd: string): Skill[] {
    return this.all(cwd).filter((s) => s.on);
  }

  /** Встроенные навыки, которые включил человек: из них программа сама выбирает подходящий (S-03). */
  optional(cwd: string): Skill[] {
    return this.list(cwd).filter((s) => s.source === "builtin" && !ON_AT_START.has(s.name));
  }

  /**
   * Все навыки по имени, и выключенные тоже. Одно имя — действует свой, затем встроенный, затем проектный:
   * чужой репозиторий не подменит ни тот, ни другой. Встроенный, который не включали, проектному не мешает.
   */
  all(cwd: string): Skill[] {
    const found = new Map<string, Skill>();
    const use = this.switches();
    const builtin = this.builtin ? this.scan(this.builtin, this.builtin, "builtin", use) : [];
    for (const s of [
      ...this.scan(this.dir, this.dir, "user", use),
      ...builtin.filter((b) => b.on),
      ...this.scan(join(cwd, ".harness", "skills"), cwd, "project", use),
      ...builtin,
    ])
      if (!found.has(s.name)) found.set(s.name, s);
    return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
  }

  /** Раздел `skills` из config.json; нет файла или он битый — начальные значения. */
  private settings(): Record<string, unknown> {
    return this.config ? object(readConfig(this.config).skills) : {};
  }

  /** Выбор человека; навыка здесь нет — действует начальное значение. */
  private switches(): Record<string, unknown> {
    return object(this.settings().use);
  }

  /** Человек сам трогал выключатель: такой навык уборка в архив не относит. */
  chosen(name: string): boolean {
    return typeof this.switches()[name] === "boolean";
  }

  /** Включить или выключить навык (S-01). Действует и в открытых чатах: со следующего сообщения. */
  setOn(name: string, on: boolean, cwd: string): void {
    if (!this.all(cwd).some((s) => s.name === name))
      throw new Error(say(`Навыка ${name} нет`, `There is no skill ${name}`));
    this.saveSettings((s) => ({ ...s, use: { ...object(s.use), [name]: on } }));
  }

  /** «Консилиум» (S-04) — не навык для модели, а кнопка для человека; выключатель у них общий. */
  get council(): boolean {
    return this.settings().council === true;
  }

  set council(on: boolean) {
    this.saveSettings((s) => ({ ...s, council: on }));
  }

  private saveSettings(next: (skills: Record<string, unknown>) => Record<string, unknown>): void {
    if (!this.config)
      throw new Error(say("Выключатели навыков здесь не сохраняются", "Skill switches are not saved here"));
    updateConfig(this.config, (cfg) => ({ ...cfg, skills: next(object(cfg.skills)) }));
  }

  /** `limit` — откуда ссылкам нельзя выходить: у проекта это сама рабочая папка. */
  private scan(root: string, limit: string, source: Skill["source"], use: Record<string, unknown>): Skill[] {
    if (!contained(root, limit)) return [];
    const out: Skill[] = [];
    for (const name of readdirSync(root).sort()) {
      const path = join(root, name, FILE);
      const text = this.readFile(path, join(root, name), root);
      const p = text === null ? "" : parseSkill(text);
      // имя папки = имя навыка (требование стандарта); скрытый текст и инъекции в описании не пускаем
      if (typeof p === "string" || p.name !== name || scanMemoryText(p.description)) continue;
      const { description } = p;
      const sha256 = createHash("sha256").update(`${name}\n${description}`).digest("hex");
      const chosen = use[name];
      const on =
        typeof chosen === "boolean"
          ? chosen
          : source !== "builtin" || ON_AT_START.has(name) || this.extra.has(name);
      out.push({ name, description, path, source, sha256, on });
    }
    return out;
  }

  private readFile(path: string, skillDir: string, root: string): string | null {
    const own = this.builtin && resolve(root) === resolve(this.builtin);
    const translated = own && lang() !== "ru" && basename(path) === FILE;
    const real =
      (translated ? contained(join(skillDir, FILE_EN), skillDir) : null) ?? contained(path, skillDir);
    if (!real || !contained(skillDir, root)) return null;
    try {
      return statSync(real).isFile() ? readFileSync(real, "utf8") : null;
    } catch {
      return null;
    }
  }

  view(args: Record<string, unknown>, cwd: string): SkillResult {
    const name = slug(args.name);
    const skill = this.all(cwd).find((s) => s.name === name);
    if (!skill) return fail(this.unknown(name, cwd));
    if (!skill.on)
      return fail(
        say(
          `Навык ${name} выключен. Включить его может пользователь на странице «Навыки».`,
          `The skill ${name} is turned off. The user can turn it on on the “Skills” page.`,
        ),
      );
    return this.read(skill, args);
  }

  /** Текст навыка без строки-заголовка: странице «Навыки» нужны и выключенные. */
  body(skill: Skill): string {
    return this.read(skill, {}).content.replace(/^.*\n\n/, "");
  }

  private read({ name, path, description }: Skill, args: Record<string, unknown>): SkillResult {
    const dir = join(path, "..");
    const file = String(args.file ?? "").trim();
    const rel = file && file !== FILE ? relative(dir, resolve(dir, file)) : FILE;
    const text = this.readFile(join(dir, rel), dir, join(dir, ".."));
    const files = otherFiles(dir);
    const extra = files.length
      ? say(
          `\n\nДругие файлы навыка (skill_view с file): ${files.join(", ")}`,
          `\n\nOther files of the skill (skill_view with file): ${files.join(", ")}`,
        )
      : "";
    if (text === null || text.includes("\0"))
      return fail(
        say(
          `В навыке ${name} нет текстового файла «${file}».${extra}`,
          `The skill ${name} has no text file “${file}”.${extra}`,
        ),
      );
    const parsed = rel === FILE ? parseSkill(text) : null;
    const body = parsed && typeof parsed === "object" ? parsed.body : text;
    const shown =
      body.length > MAX_FILE
        ? say(`${body.slice(0, MAX_FILE)}\n… [обрезано]`, `${body.slice(0, MAX_FILE)}\n… [cut]`)
        : body;
    return {
      content: say(
        `Навык ${name}${rel === FILE ? ` — ${description}` : `, файл ${rel}`}\n\n${shown}${rel === FILE ? extra : ""}`,
        `Skill ${name}${rel === FILE ? ` — ${description}` : `, file ${rel}`}\n\n${shown}${rel === FILE ? extra : ""}`,
      ),
      isError: false,
    };
  }

  manage(args: Record<string, unknown>, cwd: string, origin: MemoryOrigin = {}): SkillResult {
    const run = () => this.change(args, cwd, origin);
    return this.ledger ? this.ledger.transaction(run) : run();
  }

  private change(args: Record<string, unknown>, cwd: string, origin: MemoryOrigin): SkillResult {
    const name = slug(args.name);
    const path = join(this.dir, name, FILE);
    if (!NAME.test(name) || name.length > MAX_NAME)
      return fail(
        say(
          "Нужен name: латиница, цифры и дефисы, например build-report.",
          "name is required: Latin letters, digits and hyphens, for example build-report.",
        ),
      );
    const existing = this.all(cwd).find((s) => s.name === name);
    const own = this.readFile(path, join(this.dir, name), this.dir);

    if (args.action === "create") {
      if (own !== null)
        return fail(
          say(
            `Навык ${name} уже есть: открой его (skill_view) и поправь через patch.`,
            `The skill ${name} already exists: open it (skill_view) and correct it with patch.`,
          ),
        );
      if (existing?.source === "builtin")
        return fail(
          say(
            `Навык ${name} встроенный. Дополнение сохрани под другим именем, например ${name}-notes.`,
            `The skill ${name} is built in. Save your addition under another name, for example ${name}-notes.`,
          ),
        );
      const description = String(args.description ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const body = String(args.content ?? "").trim();
      if (!description || !body)
        return fail(
          say(
            "Для create нужны description (когда открывать) и content (шаги).",
            "create requires description (when to open it) and content (the steps).",
          ),
        );
      if (description.length > MAX_OWN_DESCRIPTION)
        return fail(
          say(
            `description длиннее ${MAX_OWN_DESCRIPTION} символов: оставь одну фразу.`,
            `description is longer than ${MAX_OWN_DESCRIPTION} characters: leave one phrase.`,
          ),
        );
      return this.save(
        name,
        `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n`,
        say("Создан", "Created"),
        {
          action: "add",
          entryAfter: `${name}: ${description}`,
          ...origin,
        },
      );
    }
    if (args.action !== "patch")
      return fail(
        say(
          `Неизвестное действие «${String(args.action)}»: create или patch.`,
          `Unknown action “${String(args.action)}”: create or patch.`,
        ),
      );
    if (own === null)
      return fail(
        existing
          ? say(
              `Навык ${name} ${existing.source === "builtin" ? "встроенный" : "принадлежит проекту"}, его можно только читать.`,
              `The skill ${name} ${existing.source === "builtin" ? "is built in" : "belongs to the project"}, it is read-only.`,
            )
          : this.unknown(name, cwd),
      );
    const from = String(args.old_text ?? "");
    const to = String(args.new_text ?? "");
    const description = String(args.description ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (!from && !description)
      return fail(
        say(
          "Для patch нужен old_text — точный фрагмент навыка, и new_text — замена; или новое description.",
          "patch requires old_text, an exact fragment of the skill, and new_text, the replacement; or a new description.",
        ),
      );
    if (description.length > MAX_OWN_DESCRIPTION)
      return fail(
        say(
          `description длиннее ${MAX_OWN_DESCRIPTION} символов: оставь одну фразу.`,
          `description is longer than ${MAX_OWN_DESCRIPTION} characters: leave one phrase.`,
        ),
      );
    let text = own;
    if (from) {
      const n = own.split(from).length - 1;
      if (n !== 1)
        return fail(
          n === 0
            ? say(
                `Фрагмента нет в навыке ${name}. Открой skill_view и скопируй точно.`,
                `The skill ${name} does not have this fragment. Open skill_view and copy it exactly.`,
              )
            : say(
                `Фрагмент встречается ${n} раза: возьми длиннее.`,
                `The fragment occurs ${n} times: take a longer one.`,
              ),
        );
      // функция — чтобы `$&` в тексте не сработал как шаблон замены
      text = own.replace(from, () => to);
    }
    if (description) text = withDescription(text, description);
    const old = parseSkill(own);
    const r = this.save(name, text, say("Исправлен", "Corrected"), {
      action: "replace",
      entryBefore: from || (typeof old === "string" ? "" : old.description),
      entryAfter: from ? to : description,
      ...origin,
    });
    const left = r.isError ? [] : leftovers(text, from, to);
    return left.length
      ? {
          ...r,
          content: say(
            `${r.content}\n\nПрежние слова ещё есть в навыке. Если они тоже устарели — исправь и их (описание — параметром description):\n${left.join("\n")}`,
            `${r.content}\n\nThe old words are still in the skill. If they are outdated too, correct them as well (the description with the description parameter):\n${left.join("\n")}`,
          ),
        }
      : r;
  }

  private save(
    name: string,
    text: string,
    verb: string,
    info: { action: "add" | "replace"; entryBefore?: string; entryAfter?: string } & MemoryOrigin,
  ): SkillResult {
    if (text.length > MAX_FILE)
      return fail(
        say(
          `Не сохранено: навык длиннее ${MAX_FILE} символов.`,
          `Not saved: the skill is longer than ${MAX_FILE} characters.`,
        ),
      );
    const p = parseSkill(text);
    if (typeof p === "string") return fail(say(`Не сохранено: ${p}.`, `Not saved: ${p}.`));
    if (p.name !== name)
      return fail(
        say(
          "Не сохранено: name в навыке менять нельзя.",
          "Not saved: the name in a skill cannot be changed.",
        ),
      );
    const reason = scanMemoryText(text);
    if (reason) return fail(say(`Не сохранено: ${reason}`, `Not saved: ${reason}`));
    const path = join(this.dir, name, FILE);
    try {
      // подложенная ссылка увела бы запись из папки навыков
      if (lstatSync(join(this.dir, name)).isSymbolicLink())
        return fail(
          say(
            `Папка навыка ${name} — ссылка, писать нельзя.`,
            `The folder of the skill ${name} is a link, writing there is not allowed.`,
          ),
        );
    } catch {
      // папки ещё нет
    }
    const change = writeLedgered(this.ledger, path, text, { ...info, source: "agent" });
    const sha256 = createHash("sha256").update(`${name}\n${p.description}`).digest("hex");
    return {
      content: say(`${verb} навык ${name}: ${p.description}`, `${verb} the skill ${name}: ${p.description}`),
      isError: false,
      skill: { path, sha256 },
      ...(change !== undefined ? { change } : {}),
    };
  }

  private unknown(name: string, cwd: string): string {
    const names = this.list(cwd).map((s) => s.name);
    return say(
      `Навыка «${name}» нет. Есть: ${names.join(", ") || "пока ни одного"}.`,
      `There is no skill “${name}”. Available: ${names.join(", ") || "none yet"}.`,
    );
  }

  /** Свой навык дословно; нет такого — пустая строка. */
  text(name: string): string {
    return this.readFile(join(this.dir, name, FILE), join(this.dir, name), this.dir) ?? "";
  }

  /** Правка навыка из UI (P6-05); пустой текст — удалить. `base` — что видел пользователь. */
  edit(name: string, text: string, base: string): void {
    const run = () => {
      const now = this.text(name);
      if (!NAME.test(name) || !now)
        throw new Error(say(`Своего навыка ${name} нет`, `There is no skill of yours called ${name}`));
      if (now !== base)
        throw new Error(
          say(
            "Навык успел измениться. Обнови страницу и повтори правку.",
            "The skill has changed in the meantime. Refresh the page and make the change again.",
          ),
        );
      const next = text.trim() ? `${text.replace(/\s+$/, "")}\n` : null;
      if (next === now) return;
      const p = next === null ? null : parseSkill(next);
      if (typeof p === "string") throw new Error(say(`Не сохранено: ${p}.`, `Not saved: ${p}.`));
      if (p && p.name !== name)
        throw new Error(
          say(
            "Не сохранено: name в навыке менять нельзя.",
            "Not saved: the name in a skill cannot be changed.",
          ),
        );
      if (next && next.length > MAX_FILE)
        throw new Error(
          say(`Навык длиннее ${MAX_FILE} символов.`, `The skill is longer than ${MAX_FILE} characters.`),
        );
      const path = join(this.dir, name, FILE);
      const about = (t: string) => {
        const s = parseSkill(t);
        return typeof s === "string" ? name : `${name}: ${s.description}`;
      };
      writeLedgered(this.ledger, path, next, {
        action: next ? "edit" : "remove",
        source: "user",
        entryBefore: about(now),
        ...(next ? { entryAfter: about(next) } : {}),
      });
      if (next === null) dropEmpty(path);
    };
    if (this.ledger) this.ledger.transaction(run);
    else run();
  }

  /** Записать навык целиком: разбор чатов собирает его сам (P6-05). */
  put(name: string, description: string, body: string, origin: MemoryOrigin): SkillResult {
    const before = this.text(name);
    const run = () =>
      this.save(
        name,
        `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n`,
        before ? say("Исправлен", "Corrected") : say("Создан", "Created"),
        { action: before ? "replace" : "add", entryAfter: `${name}: ${description}`, ...origin },
      );
    return this.ledger ? this.ledger.transaction(run) : run();
  }

  /**
   * Навыки, которые ведёт только агент: файл завёл он, и человек его не трогал. Для них — последняя правка:
   * уборка (P6-06) чужое и поправленное человеком не убирает.
   */
  agentOwned(): Map<string, MemoryLedgerEntry> {
    const last = new Map<string, MemoryLedgerEntry>();
    const human = new Set<string>();
    for (const e of this.log(LOG_ALL)) {
      if (!last.has(e.path)) last.set(e.path, e);
      if (e.source !== "agent") human.add(e.path);
    }
    const out = new Map<string, MemoryLedgerEntry>();
    for (const [path, e] of last) {
      const name = path.split(sep).at(-2) ?? "";
      if (!human.has(path) && e.after !== null && e.after === this.text(name)) out.set(name, e);
    }
    return out;
  }

  /** Убрать давно не нужный навык из списка. Текст остаётся в журнале; false — в папке есть что-то ещё. */
  archive(name: string, why: string): boolean {
    const path = join(this.dir, name, FILE);
    const p = parseSkill(this.text(name));
    if (typeof p === "string" || otherFiles(dirname(path)).length) return false;
    const run = () => {
      writeLedgered(this.ledger, path, null, {
        action: "archive",
        source: "agent",
        entryBefore: `${name}: ${p.description}`,
        why,
      });
      dropEmpty(path);
    };
    if (this.ledger) this.ledger.transaction(run);
    else run();
    return true;
  }

  archived(): ArchivedSkill[] {
    const seen = new Set<string>();
    return this.log(LOG_ALL).flatMap((e) => {
      const name = e.path.split(sep).at(-2) ?? "";
      if (seen.has(name)) return [];
      seen.add(name);
      if (e.action !== "archive" || e.before === null || readRaw(e.path) !== null) return [];
      const p = parseSkill(e.before);
      if (typeof p === "string") return [];
      return [{ change: e.id, name, description: p.description, text: e.before, at: e.at }];
    });
  }

  /** Навык из архива снова нужен: возвращает сам агент, поэтому навык остаётся его (P6-06). */
  restore(name: string, why: string): boolean {
    const old = this.archived().find((a) => a.name === name);
    if (!old) return false;
    const path = join(this.dir, name, FILE);
    const born = this.log(LOG_ALL).find((e) => e.path === path && e.quote !== undefined);
    const run = () =>
      writeLedgered(this.ledger, path, old.text, {
        action: "undo",
        source: "agent",
        revertTo: old.change,
        entryAfter: `${name}: ${old.description}`,
        why,
        // слова человека остаются при навыке: по ним разбор чатов узнаёт, что навык записал он
        ...(born?.quote !== undefined ? { quote: born.quote } : {}),
        ...(born?.threadId ? { threadId: born.threadId } : {}),
        ...(born?.turnId ? { turnId: born.turnId } : {}),
        ...(born?.itemId ? { itemId: born.itemId } : {}),
      });
    if (this.ledger) this.ledger.transaction(run);
    else run();
    return true;
  }

  /** Журнал правок своих навыков, новые сверху. */
  log(limit?: number): MemoryLedgerEntry[] {
    return this.ledger?.memoryLogIn([this.dir], limit) ?? [];
  }

  /** Отменить правку навыка: только последнюю, иначе шаги могут разойтись между собой. */
  undo(id: number): void {
    if (!this.ledger) throw new Error(say("Журнал выключен: отменить нельзя", "The log is off: cannot undo"));
    const path = undoChange(
      this.ledger,
      id,
      (p) => p.startsWith(this.dir + sep),
      () => null,
    );
    dropEmpty(path);
  }

  /** Вернуть отменённую правку навыка, если его с тех пор не трогали (BUG-073). */
  redo(id: number): void {
    if (!this.ledger)
      throw new Error(say("Журнал выключен: вернуть нельзя", "The log is off: cannot restore"));
    const path = redoChange(
      this.ledger,
      id,
      (p) => p.startsWith(this.dir + sep),
      () => null,
    );
    dropEmpty(path);
  }
}

/** Навык в архиве: файла нет, текст лежит в журнале (P6-06). */
export interface ArchivedSkill {
  /** Правка журнала: её отмена возвращает навык. */
  change: number;
  name: string;
  description: string;
  text: string;
  at: string;
}

/** Навыка больше нет — пустая папка не нужна; с другими файлами остаётся. */
function dropEmpty(path: string): void {
  try {
    if (readRaw(path) === null) rmdirSync(dirname(path));
  } catch {
    // не пуста
  }
}

/** Заменить description во frontmatter; остальные поля и тело не меняются. */
function withDescription(text: string, description: string): string {
  const end = text.indexOf("\n---", 3);
  const lines = text.slice(0, end).split("\n");
  const at = lines.findIndex((l) => l.startsWith("description:"));
  let next = at + 1;
  while (next < lines.length && /^\s/.test(lines[next] ?? "")) next++;
  lines.splice(at, next - at, `description: ${JSON.stringify(description)}`);
  return lines.join("\n") + text.slice(end);
}

/**
 * Строки, где остались слова, которые правка убрала: «команда Альфа» исправлена в шаге, но не в описании.
 * Противоречивый навык модель в следующей сессии «чинит» в обратную сторону.
 */
function leftovers(text: string, from: string, to: string): string[] {
  const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) ?? []);
  const kept = words(to);
  const gone = [...words(from)].filter((w) => !kept.has(w));
  return text
    .split("\n")
    .filter((l) => gone.some((w) => words(l).has(w)))
    .slice(0, 5)
    .map((l) => `- ${l.trim().slice(0, 200)}`);
}

/** Модель пишет имя по-разному: «Build Report», «build_report». */
const slug = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");

function otherFiles(dir: string): string[] {
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => relative(dir, join(e.parentPath, e.name)))
      .filter((f) => f !== FILE && f !== FILE_EN && !f.split(sep).some((p) => p.startsWith(".")))
      .sort()
      .slice(0, 30);
  } catch {
    return [];
  }
}

export const skillRefs = (skills: Skill[]): MemoryRef[] =>
  skills.map(({ path, sha256 }) => ({ path, sha256 }));

const line = (s: Skill) =>
  `- ${s.name}${s.source === "project" ? say(" (проект)", " (project)") : ""}: ${s.description}`;

/** Раздел снимка; null — навыков нет. */
export function renderSkills(skills: Skill[]): string | null {
  if (!skills.length) return null;
  const lines: string[] = [];
  const names: string[] = [];
  let used = 0;
  for (const s of skills) {
    const l = line(s);
    used += l.length;
    if (used <= MAX_LIST) lines.push(l);
    else names.push(s.name);
  }
  if (names.length) lines.push(say(`- ещё: ${names.join(", ")}`, `- more: ${names.join(", ")}`));
  return say(
    `${inLang(SKILLS_HEADER)}\nЗдесь только описания; порядок действий открывает skill_view.\n${lines.join("\n")}`,
    `${inLang(SKILLS_HEADER)}\nOnly descriptions here; skill_view opens the procedure.\n${lines.join("\n")}`,
  );
}

/** `off` — пути выключенных: модели сказать точнее, чем «удалён». */
export function renderSkillsUpdate(
  known: MemoryRef[],
  skills: Skill[],
  off: ReadonlySet<string> = new Set(),
): string | null {
  const seen = new Map(known.map((r) => [r.path, r.sha256]));
  const now = new Set(skills.map((s) => s.path));
  const lines = [
    ...skills.filter((s) => seen.get(s.path) !== s.sha256).map(line),
    ...known
      .filter((r) => !now.has(r.path))
      .map((r) =>
        say(
          `- ${r.path.split(sep).at(-2)}: ${off.has(r.path) ? "выключен" : "удалён"}, больше не используй`,
          `- ${r.path.split(sep).at(-2)}: ${off.has(r.path) ? "turned off" : "deleted"}, do not use it any more`,
        ),
      ),
  ];
  return lines.length ? `${inLang(SKILLS_UPDATE_HEADER)}\n${lines.join("\n")}` : null;
}

/** Какие навыки модель уже видит в треде: снимок и дельты, поверх — свои записи. */
export function knownSkills(entries: HistoryEntry[]): MemoryRef[] {
  const { start, isPruned } = compactionView(entries);
  let known = new Map<string, string>();
  for (const [i, { item }] of entries.entries()) {
    // список в элементе полный: удалённые навыки из него уходят
    if (item.type === "instructions" && item.skills)
      known = new Map(item.skills.map((r) => [r.path, r.sha256]));
    else if (item.type === "toolCall" && item.tool === SKILL_MANAGE && i >= start && !isPruned(item.id, i)) {
      const r = item.metadata?.skillFile as MemoryRef | undefined;
      if (r) known.set(r.path, r.sha256);
    }
  }
  return [...known].map(([path, sha256]) => ({ path, sha256 }));
}

export const skillViewSchema: ToolSchema = {
  name: SKILL_VIEW,
  description: both(
    'Открыть навык — проверенный порядок действий из блока «Навыки». Пример: {"name": "build-report"}',
    'Open a skill: a proven procedure from the “Skills” block. Example: {"name": "build-report"}',
  ),
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: both("Имя из блока «Навыки»", "Name from the “Skills” block") },
      file: {
        type: "string",
        description: both(
          "Другой файл навыка, если он назван в нём",
          "Another file of the skill, if the skill mentions it",
        ),
      },
    },
    required: ["name"],
    additionalProperties: false,
  },
};

export const skillManageSchema: ToolSchema = {
  name: SKILL_MANAGE,
  description: both(
    "Сохранить порядок действий как навык для будущих сессий: create — новый, patch — исправить место в своём навыке (замена точного фрагмента). " +
      "content — Markdown с разделами: ## When to Use, ## Procedure (шаги и команды), ## Pitfalls, ## Verification. " +
      'Пример: {"action": "patch", "name": "build-report", "old_text": "python3 old.py", "new_text": "python3 new.py"}',
    'Save a procedure as a skill for future sessions: create makes a new one, patch corrects a place in your own skill (replaces an exact fragment). content is Markdown with the sections ## When to Use, ## Procedure (steps and commands), ## Pitfalls, ## Verification. Example: {"action": "patch", "name": "build-report", "old_text": "python3 old.py", "new_text": "python3 new.py"}',
  ),
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["create", "patch"] },
      name: {
        type: "string",
        description: both("Латиница и дефисы: build-report", "Latin letters and hyphens: build-report"),
      },
      description: {
        type: "string",
        description: both(
          "Одна фраза: что делает и для каких просьб открывать, без деталей из шагов (create; patch — новое описание)",
          "One phrase in the user's language: what it does and for which requests to open it, without details of the steps (create; patch: a new description)",
        ),
      },
      content: { type: "string", description: both("create: тело навыка", "create: the body of the skill") },
      old_text: {
        type: "string",
        description: both("patch: точный фрагмент навыка", "patch: an exact fragment of the skill"),
      },
      new_text: { type: "string", description: both("patch: замена", "patch: the replacement") },
    },
    required: ["action", "name"],
    additionalProperties: false,
  },
};

export const SKILLS_HINT = both(
  `
- Задача подходит под описание из блока «Навыки» — первым делом открой навык через skill_view и следуй ему.
- Пользователь объяснил порядок действий на будущее или ты нашёл неочевидный рабочий порядок для задачи, которая повторится, — сохрани его через skill_manage. Порядок изменился или навык ошибся — сразу исправь его через patch во всех местах. Навык расходится со старой сессией — верен навык. Одиночные факты и предпочтения — в memory, а не в навык.`,
  `
- The task matches a description from the “Skills” block: first of all open the skill with skill_view and follow it.
- The user explained a procedure for the future, or you found a non-obvious working procedure for a task that will repeat: save it with skill_manage. If the procedure changed or the skill was wrong, correct it right away with patch in every place. If a skill and an old session differ, the skill is right. Single facts and preferences go to memory, not to a skill.`,
);
