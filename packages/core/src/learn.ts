import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { type ChatMessage, type ModelClient, ModelError, type ReasoningEffort } from "@harness/model";
import {
  both,
  fitEffort,
  type Item,
  inLang,
  LEARN_TOOL,
  type LearnState,
  locale,
  say,
  type Thread,
  TIDY_TOOL,
  type TidySummary,
} from "@harness/protocol";
import { fields, readConfig, updateConfig } from "./config-file.js";
import type { Journal } from "./journal.js";
import { asksAgent, type Recipe, recipeOf } from "./learn-commands.js";
import {
  alike,
  closest,
  covered,
  loses,
  notSaid,
  onlyNow,
  ownWords,
  related,
  SECRET,
  withoutPast,
} from "./learn-words.js";
import type { MemoryOrigin, MemoryStore, MemoryTarget } from "./memory.js";
import { type ActiveModel, ModelNotLoadedError, type Models } from "./models.js";
import type { SkillStore } from "./skills.js";
import type { SessionStore } from "./store/store.js";
import { emptyTidy, TIDY_EVERY, type TidyOptions, type TidyReport, tidyMemory, tidySkills } from "./tidy.js";
import { KEEP_FILES, tidyFiles } from "./tidy-files.js";
import { hasWebText } from "./web-guard.js";

/**
 * Разбор законченных чатов (P6-05, D-098): когда модель свободна, агент перечитывает, что сказал человек, и
 * сам записывает нужное в память и навыки. Карточки нет, поэтому решает код: модель видит только слова
 * человека, каждая запись сверяется с ними, а рабочие команды берутся из вызовов, а не из её ответа.
 */

export interface LearnOptions {
  /** Чат считается законченным, если в нём столько тихо, мс. В архив убран — сразу. */
  afterMs: number;
  /** Сколько приложением не пользовались, прежде чем занимать модель, мс. */
  idleMs: number;
}

export const DEFAULT_LEARN: LearnOptions = { afterMs: 10 * 60_000, idleMs: 2 * 60_000 };

/** `config.json`: `{"learn": false}` или `{"learn": {"afterMinutes": 30, "enabled": false}}`. */
export function loadLearnOptions(home: string): LearnOptions | false {
  const { learn } = readConfig(join(home, "config.json"));
  return learn === false || fields(learn).enabled === false ? false : learnTimes(home);
}

/** Когда разбирать — и для выключенного: включить могут на ходу. */
export function learnTimes(home: string): LearnOptions {
  const min = fields(readConfig(join(home, "config.json")).learn).afterMinutes;
  return typeof min === "number" && min >= 0 ? { ...DEFAULT_LEARN, afterMs: min * 60_000 } : DEFAULT_LEARN;
}

/** Выключатель на странице настроек (P7-01); время ожидания, если его меняли, остаётся. */
export function saveLearn(home: string, on: boolean): void {
  updateConfig(join(home, "config.json"), ({ learn, ...rest }) => ({
    ...rest,
    learn: "afterMinutes" in fields(learn) ? { ...fields(learn), enabled: on } : on,
  }));
}

const CHECK_MS = 30_000;
/** Сервер не ответил: в следующий раз не раньше. */
const RETRY_MS = 10 * 60_000;
const MAX_FAILS = 3;
/** С какого дня считать неделю до первой уборки. */
const TIDY_SINCE = "tidySince";
const MAX_TOKENS = 1_500;
const THINKING: Partial<Record<ReasoningEffort, number>> = { minimal: 2_048, low: 4_096, medium: 8_192 };
/** Слов человека в одном запросе: чат длиннее разбирается частями. */
const BATCH_CHARS = 12_000;
const MAX_FACT = 240;
const MAX_DESCRIPTION = 300;
const NOT_SAID = both("человек этого не говорил", "the person did not say this");
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

interface Said {
  item: Extract<Item, { type: "userMessage" }>;
  text: string;
  /** О чём агент спросил перед этим: без вопроса «Через make check» ни о чём не говорит. */
  asked?: string;
}

interface Fact {
  /** Сообщение, из которого запись, — по словам. */
  from: Said[];
  /** Оно же и то, которое назвала модель: слиянию нужны оба, иначе новое значение теряется. */
  heard: Said[];
  target: MemoryTarget;
  text: string;
  old?: { text: string; target: MemoryTarget };
}

export interface LearnReport {
  threadId: string;
  /** Что записано: текст и номер правки в журнале памяти. */
  saved: Array<{ text: string; change?: number }>;
  refused: Array<{ text: string; why: string }>;
  /** Прежние записи, вместо которых появились новые. */
  replaced: string[];
}

const SYSTEM = both(
  `Ты разбираешь законченный чат пользователя с агентом и решаешь, что из него пригодится агенту в следующих чатах. Перед тобой только слова пользователя: ответов агента здесь нет.

Ответь одним JSON без пояснений. В messages — каждое сообщение по порядку, даже если записывать из него нечего:
{"messages": [{"n": 1, "facts": [{"about": "once", "text": "Сделать отчёт за май в report.md"}]}, {"n": 2, "facts": [{"about": "user", "text": "Письма не длиннее пяти предложений"}]}, {"n": 3, "facts": [{"about": "memory", "text": "Сервер app слушает порт 81", "replaces": "M2"}, {"about": "memory", "text": "Резервную копию app делает Марат"}, {"about": "once", "text": "Сегодня app не запускается"}]}], "skill": null}

facts — то, что останется верным и в других чатах (once записывать не будут, но отметь):
- кто пользователь, его близкие, люди и компании, с которыми он работает, поставщики, адреса, порядок и расписание работы;
- его правила и предпочтения, даже сказанные вскользь: «я всегда…», «у нас все…», «мне везде нужно…»;
- как в его проектах что устроено и называется, какими командами что делают;
- поправки к ошибкам агента: где лежат верные данные, в каких единицах, какой адрес, порт или команда правильные.
Факт часто спрятан внутри просьбы: «напиши, что зерно возит «Лес»» — это факт о поставщике.
Поля: about — user (сам пользователь и его предпочтения), memory (дела, проекты, адреса, настройки) или once (верно только сейчас: сама задача, файл или номер из неё, строка в одном документе, поломка, событие на днях); replaces — номер прежней записи, если новая её заменяет.

Как писать:
- Словами пользователя, одной короткой фразой, понятной без чата: назови проект, компанию или предмет. Числа, адреса, имена и команды — точно как у него.
- Ничего не додумывай: чего пользователь не сказал, того в записи быть не должно.
- Одна запись — один факт: адрес, часы и имя — три записи.
- Уже записано — не повторяй. Пользователь назвал новое значение — напиши запись с новым значением и укажи replaces. Прежнее значение не упоминай.

Не записывай:
- пароли, ключи и коды;
- то, что пользователь просит найти, спрашивает или предполагает;
- язык и стиль ответов, если он о них не говорил.

skill — порядок действий для работы, которая повторится: закрыть месяц, выпустить версию, собрать отчёт. Нужен, только если пользователь сам описал не меньше трёх шагов такой работы или если ниже сказано, что агент нашёл рабочие команды. Поля: from — номер сообщения, где работа описана; name — два-три слова латиницей через дефис; description — для каких просьб открывать, словами пользователя и без конкретных дат. Шаги не пиши: их возьмут из его сообщения. Пример: {"from": 1, "name": "close-month", "description": "Закрыть месяц: итоги, архив и журнал"}. Иначе null.`,
  `You go through a finished chat between a user and an agent and decide what from it will be useful to the agent in later chats. You see only the user's words: the agent's replies are not here.

Answer with a single JSON without explanations. In messages, list every message in order, even if there is nothing to record from it:
{"messages": [{"n": 1, "facts": [{"about": "once", "text": "Make the May report in report.md"}]}, {"n": 2, "facts": [{"about": "user", "text": "Letters no longer than five sentences"}]}, {"n": 3, "facts": [{"about": "memory", "text": "The app server listens on port 81", "replaces": "M2"}, {"about": "memory", "text": "Marat makes the app backup"}, {"about": "once", "text": "Today app does not start"}]}], "skill": null}

facts are what will stay true in other chats too (once will not be recorded, but mark it):
- who the user is, their family, the people and companies they work with, suppliers, addresses, working order and schedule;
- their rules and preferences, even said in passing: “I always…”, “everyone here…”, “I need it everywhere…”;
- how things are set up and named in their projects, which commands do what;
- corrections of the agent's mistakes: where the right data is, in which units, which address, port or command is correct.
A fact is often hidden inside a request: “write that Les delivers the grain” is a fact about a supplier.
Fields: about is user (the user themselves and their preferences), memory (business, projects, addresses, settings) or once (true only now: the task itself, a file or a number from it, a line in one document, a breakdown, an event of these days); replaces is the number of the earlier entry if the new one replaces it: before writing a fact, look through “Already recorded” for an entry about the same person, place, amount or company, and if the fact changes it, give its number.

How to write:
- In the user's own words and in the user's language, never translated: if they write in Russian, the entry is in Russian. One short phrase that is clear without the chat: name the project, company or thing. Numbers, addresses, names and commands exactly as the user has them.
- Do not add anything: what the user did not say must not be in the entry.
- One entry, one fact: an address, opening hours and a name are three entries.
- Do not repeat what is already recorded. If the user gave a new value, write an entry with the new value and set replaces: every fact that changes something recorded has it, and several facts can replace the same entry. Do not mention the old value.

Do not record:
- passwords, keys and codes;
- what the user asks to find, asks about or assumes;
- the language and style of replies, unless they spoke about it.

skill is a procedure for work that will repeat: close the month, release a version, build a report. Count the steps the user named: with three or more steps of such work skill is required, even if they speak only of the current month, version or week. It is also required if it says below that the agent found working commands. Fields: from is the number of the message where the work is described; name is two or three words in Latin letters joined with hyphens; description says for which requests to open it, in the user's words and language and without specific dates. Do not write the steps: they will be taken from the user's message. Example: {"from": 1, "name": "close-month", "description": "Close the month: totals, archive and journal"}. Otherwise null.`,
);

const SAME = both(
  `В памяти агента есть запись, а пользователь сказал новое. Реши, об одном ли они. Одно и то же — когда у человека, места или предмета из записи поменялась должность, адрес, цена, срок, имя или порядок. Если новое меняет то, что в записи, ответь одной строкой — записью с новым значением, без прежнего. Если это разные сведения и верны оба, ответь одним словом: разное.`,
  "The agent's memory has an entry, and the user said something new. Decide whether both are about the same thing. They are when a person, place or thing from the entry now has a different position, address, price, deadline, name or order, even if the entry also says other things. If the new information changes any part of the entry, answer with one line: the whole entry with the new value in place of the old one, in the language of the entry. If they are different facts and both stay true, answer with one word: different.",
);

const REWRITE = both(
  `Эти записи не приняты:
{list}
Напиши их ещё раз словами самого пользователя, какими он это сказал. Не получается — пропусти. Ответь таким же JSON, только с этими записями.`,
  `These entries were not accepted:
{list}
Write them again in the user's own words, exactly as they said it and in their language. If that does not work, skip it. Answer with the same JSON, with these entries only.`,
);

const MERGE = both(
  `Ты правишь одну запись в памяти агента. Пользователь сказал новое: измени в записи только то, что изменилось с его слов, остальное сохрани слово в слово. Прежние значения не упоминай, от себя ничего не добавляй. Ответь одной строкой — новым текстом записи, без кавычек и пояснений.`,
  "You are editing one entry in the agent's memory. The user said something new: change in the entry only what has changed according to their words, keep the rest word for word and in the same language. Do not mention the old values, do not add anything of your own. Answer with one line: the new text of the entry, without quotes or explanations.",
);

export interface LearnerOptions extends LearnOptions {
  store: SessionStore;
  client: ModelClient;
  memory: MemoryStore;
  skills?: SkillStore | undefined;
  /** Нет — модель подменили (тесты): считаем, что она на месте. */
  models?: Pick<Models, "resolve" | "switching" | "onChange"> | undefined;
  model: () => string;
  effort?: ReasoningEffort | undefined;
  journal?: Journal | undefined;
  /** Папка базы: рядом с ней уборка чистит старые копии. Нет — база в памяти, чистить нечего. */
  home?: string | undefined;
  onError?: (e: unknown) => void;
  now?: () => Date;
}

export class Learner {
  private readonly o: LearnerOptions;
  private readonly now: () => Date;
  private readonly listeners = new Set<() => void>();
  private readonly offs: Array<() => void> = [];
  private waiting: (threadId: string) => boolean = () => false;
  private timer: NodeJS.Timeout | undefined;
  private off = false;
  /** Без `threadId` — уборка. */
  private work: { threadId?: string; ac: AbortController; done: Promise<void> } | undefined;
  private lastUse = 0;
  private notBefore = 0;
  /** На каких чатах разбор падает: после третьего раза ждут перезапуска, очередь идёт дальше. */
  private readonly fails = new Map<string, number>();
  /** Что уборка уже успела: её могут прервать, тогда она продолжится потом. */
  private tidying = emptyTidy();

  constructor(o: LearnerOptions) {
    this.o = o;
    this.now = o.now ?? (() => new Date());
  }

  /** `waiting` — ждёт ли чат ответа человека: такой модель не занимает. */
  start(waiting: (threadId: string) => boolean = () => false): void {
    this.off = false;
    if (this.timer) return;
    this.waiting = waiting;
    this.lastUse = this.now().getTime();
    // первая уборка — через неделю: свежие записи перепроверять рано
    if (this.o.store.note(TIDY_SINCE) === undefined)
      this.o.store.setNote(TIDY_SINCE, this.now().toISOString());
    this.timer = setInterval(() => void this.check(), CHECK_MS);
    this.timer.unref();
    this.offs.push(
      this.o.store.subscribe((e) => {
        if (e.type === "turn/queued" || e.type === "turn/started") {
          this.yieldModel();
        } else if (e.type === "turn/completed") this.lastUse = this.now().getTime();
        if (e.type === "turn/completed" || e.type === "thread/archived") this.changed();
      }),
    );
    const off = this.o.models?.onChange(() => {
      this.notBefore = 0;
      if (this.o.models?.switching) this.work?.ac.abort();
    });
    if (off) this.offs.push(off);
  }

  get enabled(): boolean {
    return !this.off;
  }

  /** Выключатель на странице настроек; `start()` включает снова. */
  async turnOff(): Promise<void> {
    this.off = true;
    await this.stop();
  }

  /** Модель нужна чату: недоразобранное начнём потом заново. */
  yieldModel(): void {
    this.lastUse = this.now().getTime();
    this.work?.ac.abort();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    for (const off of this.offs.splice(0)) off();
    this.work?.ac.abort();
    await this.work?.done;
  }

  onChange(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Для страницы «Память»: что разбираем и сколько чатов ждут. */
  state(): LearnState {
    const id = this.work?.threadId;
    const thread = id === undefined ? undefined : this.o.store.getThread(id);
    return {
      waiting: this.o.store.unlearned().filter((c) => c.threadId !== id).length,
      ...(thread ? { now: { threadId: thread.id, title: thread.title } } : {}),
      ...(this.work && id === undefined ? { tidying: true } : {}),
      ...lastTidy(this.o.store),
    };
  }

  /** Разобрать всё, чему пора, если модель свободна; раз в неделю после этого — уборка. */
  async check(): Promise<void> {
    while (this.timer && !this.work) {
      const now = this.now().getTime();
      if (now < this.notBefore || now - this.lastUse < this.o.idleMs) return;
      if (this.o.store.busyThreads().some((id) => !this.waiting(id))) return;
      const next = this.o.store
        .unlearned()
        .filter((c) => (this.fails.get(c.threadId) ?? 0) < MAX_FAILS)
        .find((c) => c.archived || now - Date.parse(c.endedAt) >= this.o.afterMs);
      if (!next && ((this.fails.get(TIDY_TOOL) ?? 0) >= MAX_FAILS || !this.tidyDue(now))) return;
      const ac = new AbortController();
      const done = next
        ? this.attempt(next.threadId, () => this.review(next.threadId, ac.signal), ac.signal)
        : this.attempt(TIDY_TOOL, () => this.tidy(ac.signal), ac.signal);
      this.work = { ...(next ? { threadId: next.threadId } : {}), ac, done };
      this.changed();
      await done;
      this.work = undefined;
      this.changed();
    }
  }

  private async attempt(key: string, run: () => Promise<unknown>, signal: AbortSignal): Promise<void> {
    try {
      await run();
    } catch (e) {
      if (signal.aborted) return;
      // модель не загружена или сервер молчит — обычное дело: ждём, чат не виноват
      if (e instanceof ModelNotLoadedError || (e instanceof ModelError && e.retryable)) {
        this.notBefore = this.now().getTime() + RETRY_MS;
        return;
      }
      this.fails.set(key, (this.fails.get(key) ?? 0) + 1);
      if (!(e instanceof ModelError)) this.o.onError?.(e);
    }
  }

  private tidyDue(now: number): boolean {
    const last = lastTidy(this.o.store).tidied?.at ?? this.o.store.note(TIDY_SINCE);
    return last !== undefined && now - Date.parse(last) >= TIDY_EVERY;
  }

  /** Уборка (P6-06): старые копии файлов, навыки без дела, повторы и устаревшее в памяти. */
  async tidy(signal?: AbortSignal): Promise<TidyReport> {
    const { store, memory, skills, home, journal } = this.o;
    const started = performance.now();
    const report = this.tidying;
    const now = this.now();
    if (home) {
      const inUse = store.filesInUse(new Date(now.getTime() - KEEP_FILES).toISOString());
      const gone = await tidyFiles(home, now, inUse);
      report.files += gone.files;
      report.bytes += gone.bytes;
    }
    let model: Awaited<ReturnType<Learner["ready"]>> | undefined;
    const ask: TidyOptions["ask"] = async (system, user, maxTokens) => {
      signal?.throwIfAborted();
      model ??= await this.ready(this.o.models);
      const messages: ChatMessage[] = [
        { role: "system", content: system },
        { role: "user", content: user },
      ];
      return this.chat(undefined, model, messages, signal, maxTokens);
    };
    const o: TidyOptions = { store, memory, skills, now, ask };
    tidySkills(o, report);
    await tidyMemory(o, report);
    signal?.throwIfAborted();
    this.tidying = emptyTidy();
    const summary: TidySummary = {
      at: now.toISOString(),
      removed: report.removed.length,
      changed: report.changed.length,
      archived: report.archived.length,
      files: report.files,
      bytes: report.bytes,
    };
    store.setNote(TIDY_TOOL, JSON.stringify(summary));
    journal?.write(
      {
        kind: "tool",
        tool: TIDY_TOOL,
        ok: true,
        ms: Math.round(performance.now() - started),
        text: say(
          `убрано ${summary.removed}, исправлено ${summary.changed}, в архив ${summary.archived}, старых файлов ${summary.files}`,
          `removed ${summary.removed}, corrected ${summary.changed}, archived ${summary.archived}, old files ${summary.files}`,
        ),
      },
      {
        output: [
          ...report.removed.map((r) => say(`убрано (${r.why}): ${r.text}`, `removed (${r.why}): ${r.text}`)),
          ...report.changed.map((r) =>
            say(`исправлено (${r.why}): ${r.was} → ${r.text}`, `corrected (${r.why}): ${r.was} → ${r.text}`),
          ),
          ...report.archived.map((name) => say(`навык в архив: ${name}`, `skill archived: ${name}`)),
        ].join("\n"),
      },
    );
    return report;
  }

  /** Разобрать новые сообщения чата. Прервали или модель не ответила — чат останется неразобранным. */
  async review(threadId: string, signal?: AbortSignal): Promise<LearnReport> {
    const { store, models } = this.o;
    const started = performance.now();
    const thread = store.getThread(threadId);
    const report: LearnReport = { threadId, saved: [], refused: [], replaced: [] };
    if (!thread) return report;
    const since = store.learnedUntil(threadId) ?? "";
    const ended = new Map(store.listTurns(threadId).map((t) => [t.id, t.endedAt ?? t.createdAt]));
    const until = [since, ...ended.values()].sort().at(-1) as string;
    // задачу по расписанию отправляет приложение: она приходит каждый день и ничего нового не говорит
    const auto = thread.schedule ? store.firstTurn(threadId) : undefined;
    const items = store.history(threadId).map((e) => e.item);
    const web = hasWebText(items);
    let answer = "";
    const said = items.flatMap((item): Said[] => {
      if (item.type === "agentMessage") answer = item.text;
      if (item.type !== "userMessage" || item.turnId === auto) return [];
      const text = ownWords(item.text);
      const asked = web ? undefined : questionBefore(text, answer);
      return text ? [{ item, text, ...(asked ? { asked } : {}) }] : [];
    });
    const fresh = (turnId: string) => (ended.get(turnId) ?? "") > since;
    const news = said.filter((s) => fresh(s.item.turnId));
    if (news.length) {
      const model = await this.ready(models);
      const words = said.map((s) => s.text).join("\n");
      const recipe = this.o.skills
        ? recipeOf(
            items.filter((i) => fresh(i.turnId)),
            words,
            thread.cwd,
          )
        : null;
      const batches = inBatches(news);
      for (const [i, batch] of batches.entries()) {
        const old = said.slice(0, said.indexOf(batch[0] as Said));
        const last = i === batches.length - 1;
        await this.batch(thread, model, { batch, old, words, recipe: last ? recipe : null }, report, signal);
      }
    }
    signal?.throwIfAborted();
    store.setLearned(threadId, until);
    this.o.journal?.write(
      {
        kind: "tool",
        tool: LEARN_TOOL,
        ok: true,
        threadId,
        ms: Math.round(performance.now() - started),
        text: say(
          `записано ${report.saved.length}, отклонено ${report.refused.length}`,
          `recorded ${report.saved.length}, rejected ${report.refused.length}`,
        ),
      },
      {
        output: [
          ...report.saved.map((s) => say(`записано: ${s.text}`, `recorded: ${s.text}`)),
          ...report.refused.map((r) =>
            say(`отклонено (${r.why}): ${r.text}`, `rejected (${r.why}): ${r.text}`),
          ),
        ].join("\n"),
      },
    );
    return report;
  }

  private async ready(models: LearnerOptions["models"]): Promise<{ key: string; effort?: ReasoningEffort }> {
    if (!models) return { key: this.o.model(), ...(this.o.effort ? { effort: this.o.effort } : {}) };
    if (models.switching)
      throw new ModelNotLoadedError(say("Модель ещё загружается", "The model is still loading"));
    const now: ActiveModel = await models.resolve();
    return { key: now.key, ...(this.o.effort ? { effort: fitEffort(this.o.effort, now.efforts) } : {}) };
  }

  private async batch(
    thread: Thread,
    model: { key: string; effort?: ReasoningEffort },
    p: { batch: Said[]; old: Said[]; words: string; recipe: Recipe | null },
    report: LearnReport,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const { memory, skills } = this.o;
    const known = memory.readAll().flatMap((f) =>
      f.entries.map((text, i) => ({
        id: `${f.target === "user" ? "U" : "M"}${i + 1}`,
        text,
        target: f.target,
      })),
    );
    const rejected = memory.rejected();
    const own = (skills?.all(skills.dir) ?? []).filter((s) => s.source === "user");
    const project = basename(thread.cwd);
    const day = (s: Said) => new Date(s.item.createdAt).toLocaleDateString(locale());
    const about = [
      say(
        `Уже записано:\n${known.map((k) => `${k.id}. ${k.text}`).join("\n") || "ничего"}`,
        `Already recorded:\n${known.map((k) => `${k.id}. ${k.text}`).join("\n") || "nothing"}`,
      ),
      rejected.length
        ? say(
            `Пользователь убрал из памяти, снова не записывай:\n${rejected
              .slice(0, 20)
              .map((r) => `- ${r}`)
              .join("\n")}`,
            `The user removed these from memory, do not record them again:\n${rejected
              .slice(0, 20)
              .map((r) => `- ${r}`)
              .join("\n")}`,
          )
        : "",
      own.length
        ? say(
            `Навыки уже есть:\n${own.map((s) => `- ${s.name}: ${s.description}`).join("\n")}`,
            `Skills that already exist:\n${own.map((s) => `- ${s.name}: ${s.description}`).join("\n")}`,
          )
        : "",
      p.old.length
        ? say(
            `Раньше в этом чате, уже разобрано:\n${p.old
              .map((s) => s.text)
              .join("\n")
              .slice(-1_500)}`,
            `Earlier in this chat, already gone through:\n${p.old
              .map((s) => s.text)
              .join("\n")
              .slice(-1_500)}`,
          )
        : "",
      p.recipe
        ? say(
            "Агент долго подбирал команды для этой работы и нашёл рабочие, их запишут без тебя: skill обязателен.",
            "The agent spent a long time finding commands for this work and found working ones, they will be recorded without you: skill is required.",
          )
        : "",
      existsSync(join(thread.cwd, ".git"))
        ? say(`Проект, о котором чат: ${project}`, `The project the chat is about: ${project}`)
        : "",
      say(
        `Сообщения пользователя:\n${p.batch.map((s, i) => `[${i + 1}] (${day(s)}) ${s.asked ? `(агент спросил: «${s.asked}») ` : ""}${s.text}`).join("\n\n")}`,
        `The user's messages:\n${p.batch.map((s, i) => `[${i + 1}] (${day(s)}) ${s.asked ? `(the agent asked: “${s.asked}”) ` : ""}${s.text}`).join("\n\n")}`,
      ),
    ];
    const messages: ChatMessage[] = [
      { role: "system", content: inLang(SYSTEM) },
      { role: "user", content: about.filter(Boolean).join("\n\n") },
    ];
    const plan = await this.ask(thread, model, messages, signal);
    const context = [project, ...known.map((k) => k.text)].join("\n");
    const factsOf = (from: Plan) =>
      from.messages.flatMap((m) =>
        m.facts.flatMap((f): Fact[] => {
          if (f.about === "once") return [];
          const text = withoutPast(String(f.text ?? "").replace(/\s+/g, " "));
          const said =
            p.batch[
              closest(
                text,
                p.batch.map((s) => s.text),
                Number(m.n) - 1,
              )
            ];
          const old = known.find((k) => k.id === String(f.replaces ?? ""));
          const target: MemoryTarget = f.about === "user" ? "user" : "memory";
          const heard = p.batch.filter((s, i) => s === said || i === Number(m.n) - 1);
          return text ? [{ from: said ? [said] : [], heard, target, text, ...(old ? { old } : {}) }] : [];
        }),
      );
    // чего человек не говорил, модель переписывает его словами — один раз
    const ours: Fact[] = [];
    const foreign: string[] = [];
    // из одной фразы выходят две записи, одна внутри другой: оставшись, короткая потом не обновится
    const add = (f: Fact) => {
      const wider = ours.find((o) => covered(f.text, o.text));
      const kept = wider ?? f;
      const inside = wider ? [f] : ours.filter((o) => covered(o.text, f.text));
      for (const o of inside) {
        if (o.old && !kept.old) kept.old = o.old;
        kept.heard = p.batch.filter((s) => kept.heard.includes(s) || o.heard.includes(s));
        if (o !== f) ours.splice(ours.indexOf(o), 1);
      }
      if (!wider) ours.push(f);
    };
    const sift = (facts: Fact[]) => {
      for (const f of facts) {
        if (!f.old && onlyNow(f.text, f.from.map((s) => s.text).join("\n"))) {
          report.refused.push({ text: f.text, why: say("только для этой задачи", "only for this task") });
          continue;
        }
        const extra = notSaid(f.text, `${p.words}\n${f.old?.text ?? ""}`, context);
        if (extra) {
          foreign.push(`- ${say(`«${f.text}»`, `“${f.text}”`)}: ${inLang(NOT_SAID)}: ${extra}`);
          report.refused.push({ text: f.text, why: `${inLang(NOT_SAID)}: ${extra}` });
        } else add(f);
      }
    };
    sift(factsOf(plan));
    if (foreign.length) {
      messages.push({
        role: "user",
        content: inLang(REWRITE).replace("{list}", foreign.join("\n")),
      });
      const again = factsOf(await this.ask(thread, model, messages, signal));
      // вместе с исправленными модель повторяет и остальные записи
      sift(again.filter((f) => !ours.some((o) => related(f.text, o.text))));
    }
    // во что прежние записи превратились в этом же чате
    const renewed = new Map<string, string>();
    const save = (f: Fact) => {
      const first = f.old && !report.replaced.includes(f.old.text) ? f.old.text : undefined;
      const why = this.save(f, p.words, context, rejected, report);
      if (why) report.refused.push({ text: f.text, why });
      else if (first) {
        renewed.set(first, f.text);
        // замену заменили ещё раз
        for (const [was, now] of renewed) if (now === first) renewed.set(was, f.text);
      }
      return !why;
    };
    const merged = new Set<Fact>();
    for (const f of ours) {
      if (merged.has(f)) continue;
      const same = f.old ? ours.filter((x) => x.old === f.old) : [f];
      // в прежней записи было и то, о чём человек сейчас не говорил: терять это нельзя
      if (f.old && loses(f.old.text, same.map((x) => x.text).join("\n"))) {
        const from = p.batch.filter((s) => same.some((x) => x.heard.includes(s)));
        const text = await this.merge(thread, model, f.old.text, from, signal);
        if (text && save({ ...f, text, from })) {
          for (const x of same) merged.add(x);
          continue;
        }
      }
      // модель не заметила, что об этом уже есть запись
      const rival = f.old
        ? undefined
        : known
            .map((k) => ({ ...k, text: renewed.get(k.text) ?? k.text }))
            .find(
              (k) => !report.replaced.includes(k.text) && related(f.text, k.text) && !covered(f.text, k.text),
            );
      if (rival) {
        const text = await this.sameThing(thread, model, rival.text, f.text, signal);
        if (text && save({ ...f, text, old: rival })) continue;
      }
      save(f);
    }
    if (skills && (plan.skill || p.recipe)) {
      const why = this.saveSkill(skills, plan.skill, p, p.batch[Number(plan.skill?.from) - 1], report);
      if (why)
        report.refused.push({
          text: say(`навык ${String(plan.skill?.name ?? "")}`, `skill ${String(plan.skill?.name ?? "")}`),
          why,
        });
    }
  }

  /** Запись в память; строка — почему её нет. */
  private save(
    f: Fact,
    words: string,
    context: string,
    rejected: string[],
    report: LearnReport,
  ): string | null {
    const { memory } = this.o;
    const { text, from, target } = f;
    const last = from.at(-1);
    if (!text || !last)
      return say("не указано, из какого сообщения", "the message it comes from is not given");
    if (text.length > MAX_FACT)
      return say(`длиннее ${MAX_FACT} символов`, `longer than ${MAX_FACT} characters`);
    if (text.includes(inLang(SECRET)))
      return say("в записи пароль или ключ", "the entry has a password or a key");
    const extra = notSaid(text, `${words}\n${f.old?.text ?? ""}`, context);
    if (extra) return `${inLang(NOT_SAID)}: ${extra}`;
    if (rejected.some((r) => r.toLowerCase() === text.toLowerCase() || alike(text, r)))
      return say("человек это убрал", "the person removed this");
    // пока шёл запрос, запись могли поменять
    const now = memory.readAll().flatMap((x) => x.entries);
    // прежнюю запись уже заменил другой факт из того же чата: этот ложится рядом
    const old = f.old && report.replaced.includes(f.old.text) ? undefined : f.old;
    const twin = now.find((e) => e !== old?.text && covered(text, e));
    if (twin) return say(`уже есть: ${twin}`, `already there: ${twin}`);
    if (old) {
      if (!now.includes(old.text))
        return say("прежняя запись уже изменилась", "the earlier entry has already changed");
      if (covered(text, old.text)) return say("ничего нового", "nothing new");
      if (this.saidAt(old.text) > last.item.createdAt)
        return say("запись новее этих слов", "the entry is newer than these words");
    }
    const origin: MemoryOrigin = {
      threadId: last.item.threadId,
      turnId: last.item.turnId,
      itemId: last.item.id,
      quote: from
        .map((s) => s.text)
        .join("\n")
        .slice(0, 500),
    };
    const r = memory.apply(
      old
        ? { action: "replace", target: old.target, old_text: old.text, text }
        : { action: "add", target, text },
      origin,
    );
    if (r.isError) return r.content.split("\n")[0] ?? say("не записано", "not recorded");
    if (old) report.replaced.push(old.text);
    report.saved.push({ text, ...(r.change !== undefined ? { change: r.change } : {}) });
    return null;
  }

  /** Когда человек сказал то, что в записи; своими руками или в самом чате — когда она появилась. */
  private saidAt(entry: string): string {
    const e = this.o.memory.bornIn(entry);
    const item = e?.quote !== undefined && e.itemId ? this.o.store.getItem(e.itemId)?.item : undefined;
    return item?.createdAt ?? e?.at ?? "";
  }

  /** Навык: порядок — словами человека, команды — из вызовов агента; от модели только имя и описание. */
  private saveSkill(
    skills: SkillStore,
    plan: Plan["skill"],
    p: { batch: Said[]; words: string; recipe: Recipe | null },
    from: Said | undefined,
    report: LearnReport,
  ): string | null {
    const { recipe } = p;
    const said = from ?? p.batch.find((s) => recipe?.scripts.some((x) => s.text.includes(x))) ?? p.batch[0];
    if (!said) return say("не указано, из какого сообщения", "the message it comes from is not given");
    const steps = stepsIn(said.text);
    if (!recipe && steps < 3) return say("в сообщении нет порядка действий", "the message has no procedure");
    const planned = String(plan?.name ?? "")
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, "-");
    const script =
      recipe?.scripts
        .at(-1)
        ?.split("/")
        .at(-1)
        ?.replace(/\.\w+$/, "")
        .toLowerCase() ?? "";
    const name = NAME.test(planned) && planned.length <= 64 ? planned : `run-${script}`;
    if (!NAME.test(name)) return say("нет подходящего имени", "no suitable name");
    let about = String(plan?.description ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (!about || about.length > MAX_DESCRIPTION || notSaid(about, p.words))
      about = say(
        `Такая же работа: ${said.text.replace(/\s+/g, " ").slice(0, 200)}`,
        `The same kind of work: ${said.text.replace(/\s+/g, " ").slice(0, 200)}`,
      );
    const log = skills.log(10_000);
    const nameOf = (path: string) => path.split("/").at(-2) ?? "";
    const knows = (text: string) =>
      Boolean(recipe?.scripts.length && recipe.scripts.every((s) => text.includes(s)));
    for (const e of log)
      if (e.source !== "agent" && e.after === null && !skills.text(nameOf(e.path)))
        if (
          nameOf(e.path) === name ||
          knows(e.before ?? "") ||
          alike(about, (e.entryBefore ?? "").replace(/^\S+: /, ""))
        )
          return say("человек убрал такой навык", "the person removed this skill");
    const all = skills.all(skills.dir);
    const mine = all.filter((s) => s.source === "user");
    const old = mine.find((s) => s.name === name) ?? mine.find((s) => knows(skills.text(s.name)));
    const date = new Date(said.item.createdAt).toLocaleDateString(locale());
    const parts = skillParts(steps >= 3 ? said.text : "", recipe, date);
    if (old && !old.on) return say("человек выключил такой навык", "the person turned this skill off");
    if (old) {
      const last = log.find((e) => e.path === old.path);
      const text = skills.text(old.name);
      if (last?.source !== "agent" || last.quote === undefined)
        return say(`навык ${old.name} уже есть`, `the skill ${old.name} already exists`);
      const known = (recipe?.commands ?? []).every((c) => text.includes(c));
      if (known && (steps < 3 || text.includes(quoted(said.text))))
        return say(`навык ${old.name} уже есть`, `the skill ${old.name} already exists`);
      // новое важнее старого, но чего в этом чате не было, остаётся прежним
      // не надпись: разделы навыка на любом языке
      parts.order ||= section(text, "Порядок") || section(text, "Procedure");
      // не надпись: разделы навыка на любом языке
      parts.commands ||= section(text, "Команды") || section(text, "Commands");
    }
    const body = [parts.order, parts.commands].filter(Boolean).join("\n\n");
    // встроенный с таким именем не заслоняем
    const free = all.some((s) => s.name === name && s.source === "builtin") ? `${name}-notes` : name;
    const r = skills.put(old?.name ?? free, about, body, {
      threadId: said.item.threadId,
      turnId: said.item.turnId,
      itemId: said.item.id,
      quote: said.text.slice(0, 500),
    });
    if (r.isError) return r.content;
    report.saved.push({
      text: say(`навык ${old?.name ?? free}: ${about}`, `skill ${old?.name ?? free}: ${about}`),
      ...(r.change !== undefined ? { change: r.change } : {}),
    });
    return null;
  }

  private async ask(
    thread: Thread,
    model: { key: string; effort?: ReasoningEffort },
    messages: ChatMessage[],
    signal: AbortSignal | undefined,
  ): Promise<Plan> {
    for (let attempt = 1; ; attempt++) {
      const content = await this.chat(thread.id, model, messages, signal);
      const plan = parsePlan(content);
      if (plan) {
        messages.push({ role: "assistant", content });
        return plan;
      }
      // не разобрать и со второго раза — записывать нечего: гадать в памяти нельзя
      if (attempt === 2) return { messages: [], skill: null };
      messages.push(
        { role: "assistant", content },
        {
          role: "user",
          content: say(
            "Это не разобрать. Ответь ещё раз: только JSON с полями messages и skill.",
            "This cannot be parsed. Answer again: only JSON with the fields messages and skill.",
          ),
        },
      );
    }
  }

  /** Новое значение вместо прежней записи; пусто — это о разном. */
  private async sameThing(
    thread: Thread,
    model: { key: string; effort?: ReasoningEffort },
    old: string,
    text: string,
    signal: AbortSignal | undefined,
  ): Promise<string> {
    const content = await this.chat(
      thread.id,
      model,
      [
        { role: "system", content: inLang(SAME) },
        { role: "user", content: say(`Запись: ${old}\n\nНовое: ${text}`, `Entry: ${old}\n\nNew: ${text}`) },
      ],
      signal,
    );
    const answer = content.trim().split("\n")[0] ?? "";
    return /^(разное|different)/i.test(answer) ? "" : withoutPast(answer);
  }

  /** Прежняя запись с новыми словами человека: одной строкой; пусто — не вышло. */
  private async merge(
    thread: Thread,
    model: { key: string; effort?: ReasoningEffort },
    old: string,
    from: Said[],
    signal: AbortSignal | undefined,
  ): Promise<string> {
    const said = [...new Set(from.map((s) => s.text))].join("\n");
    const content = await this.chat(
      thread.id,
      model,
      [
        { role: "system", content: inLang(MERGE) },
        {
          role: "user",
          content: say(
            `Запись: ${old}\n\nПользователь сказал:\n${said}`,
            `Entry: ${old}\n\nThe user said:\n${said}`,
          ),
        },
      ],
      signal,
    );
    return withoutPast(content.trim().split("\n")[0] ?? "");
  }

  /** `threadId` нет — это уборка: она не об одном чате. */
  private async chat(
    threadId: string | undefined,
    model: { key: string; effort?: ReasoningEffort },
    messages: ChatMessage[],
    signal: AbortSignal | undefined,
    maxTokens = MAX_TOKENS,
  ): Promise<string> {
    const req = {
      model: model.key,
      messages,
      temperature: 0,
      maxTokens: maxTokens + ((model.effort && THINKING[model.effort]) ?? 0),
      ...(model.effort ? { reasoningEffort: model.effort } : {}),
    };
    const log = this.o.journal?.ask(
      threadId ? { threadId } : {},
      threadId ?? TIDY_TOOL,
      req,
      threadId ? "learn" : "tidy",
    );
    try {
      const res = await this.o.client.chat(req, {
        ...(signal ? { signal } : {}),
        ...(log ? { onRetry: log.retry } : {}),
      });
      log?.answer(res);
      signal?.throwIfAborted();
      return res.content;
    } catch (e) {
      log?.failed(e);
      throw e;
    }
  }

  private changed(): void {
    for (const l of this.listeners) l();
  }
}

/** Чем кончилась последняя уборка; не было ни одной — пусто. */
function lastTidy(store: SessionStore): { tidied?: TidySummary } {
  const note = store.note(TIDY_TOOL);
  return note ? { tidied: JSON.parse(note) as TidySummary } : {};
}

interface Plan {
  messages: Array<{ n?: unknown; facts: Array<{ about?: unknown; text?: unknown; replaces?: unknown }> }>;
  skill: { from?: unknown; name?: unknown; description?: unknown } | null;
}

/** Ответ модели; null — это не JSON нужного вида. */
export function parsePlan(content: string): Plan | null {
  const from = content.indexOf("{");
  const to = content.lastIndexOf("}");
  if (from < 0 || to < from) return null;
  try {
    const v = JSON.parse(content.slice(from, to + 1)) as { messages?: unknown; skill?: unknown };
    const object = (x: unknown): x is Record<string, unknown> =>
      Boolean(x) && typeof x === "object" && !Array.isArray(x);
    if (!Array.isArray(v.messages)) return null;
    return {
      messages: v.messages
        .filter(object)
        .map((m) => ({ n: m.n, facts: Array.isArray(m.facts) ? m.facts.filter(object) : [] })),
      skill: object(v.skill) ? v.skill : null,
    };
  } catch {
    return null;
  }
}

/** Вопрос агента, на который человек ответил парой слов; в нём может быть и пересказ чужого — такой не берём. */
function questionBefore(text: string, answer: string): string | undefined {
  if (text.length > 60) return undefined;
  const q = /[^.!?\n]{5,200}\?\s*$/.exec(answer.trim())?.[0].trim();
  return q && !asksAgent(q) ? q : undefined;
}

/** Сколько действий описано в сообщении: предложения и пункты списка, где есть повеление или порядок. */
const stepsIn = (text: string) =>
  text
    .split(/(?<=[.;!?])\s+(?=\p{Lu})|\n+|;\s+|,\s+(?:потом|затем|после этого|then|and then|after that)\s+/u)
    .filter((s) => s.trim().length > 8).length;

const quoted = (text: string) =>
  text
    .split("\n")
    .map((l) => `> ${l}`.trimEnd())
    .join("\n");

function skillParts(words: string, recipe: Recipe | null, date: string) {
  return {
    order: words
      ? say(
          `## Порядок\n\nТак его описал пользователь ${date}. Даты, числа и имена файлов там из прошлого раза: возьми новые.\n\n${quoted(words)}`,
          `## Procedure\n\nThe user described it this way on ${date}. The dates, numbers and file names in it are from the last time: use the new ones.\n\n${quoted(words)}`,
        )
      : "",
    commands: recipe
      ? say(
          `## Команды\n\nСработали ${date}, запускать из рабочей папки по порядку. Начни сразу с них: в прошлый раз подбор занял ${recipe.calls} вызовов. Даты и имена файлов возьми из новой задачи.\n\n${recipe.commands.map((c, i) => `${i + 1}. \`${c}\``).join("\n")}`,
          `## Commands\n\nWorked on ${date}, run them from the working folder in order. Start with them right away: last time it took ${recipe.calls} calls to find them. Take the dates and file names from the new task.\n\n${recipe.commands.map((c, i) => `${i + 1}. \`${c}\``).join("\n")}`,
        )
      : "",
  };
}

/** Часть навыка под заголовком, вместе с ним. */
function section(text: string, title: string): string {
  const at = text.indexOf(`## ${title}`);
  if (at < 0) return "";
  const next = text.indexOf("\n## ", at + 1);
  return text.slice(at, next < 0 ? undefined : next).trim();
}

function inBatches(all: Said[]): Said[][] {
  const out: Said[][] = [];
  let size = 0;
  for (const s of all) {
    const batch = out.at(-1);
    if (!batch || size + s.text.length > BATCH_CHARS) {
      out.push([s]);
      size = s.text.length;
    } else {
      batch.push(s);
      size += s.text.length;
    }
  }
  return out;
}
