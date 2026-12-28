import { both, inLang, say } from "@harness/protocol";
import { asked, changesIn, onlyNow, ownWords, related, repeated, repeating, swapped } from "./learn-words.js";
import type { MemoryOrigin, MemoryStore, MemoryTarget } from "./memory.js";
import type { SkillStore } from "./skills.js";
import type { SessionStore } from "./store/store.js";

/**
 * Уборка памяти и навыков (P6-06, D-099): раз в неделю, когда модель свободна. Модель только отвечает на
 * короткие вопросы об одной записи, правит память код. Записи человека и то, что он поправил или вернул,
 * не трогаем. Каждая правка — строка журнала с причиной, её можно отменить.
 */

const DAY = 24 * 60 * 60_000;
export const TIDY_EVERY = 7 * DAY;
/** Навык никто не открывал столько: в списке он отмечен как устаревший, потом уходит в архив. */
export const SKILL_STALE = 14 * DAY;
export const SKILL_ARCHIVE = 30 * DAY;
const MAX_ENTRY = 240;
/** О скольких последних словах человека спрашивать по одной записи. */
const MAX_LATER = 4;

export interface TidyReport {
  removed: Array<{ text: string; why: string }>;
  changed: Array<{ was: string; text: string; why: string }>;
  /** Навыки, убранные в архив. */
  archived: string[];
  /** Старые копии картинок, расшифровки и выводы команд. */
  files: number;
  bytes: number;
}

export const emptyTidy = (): TidyReport => ({ removed: [], changed: [], archived: [], files: 0, bytes: 0 });

export interface TidyOptions {
  store: SessionStore;
  memory: MemoryStore;
  skills?: SkillStore | undefined;
  now: Date;
  /** Один вопрос модели и её ответ. Прервали — бросает. */
  ask: (system: string, user: string, maxTokens: number) => Promise<string>;
}

const ONCE = both(
  `Агент записал это в свою память, разбирая чат. Ниже запись и слова пользователя, из которых она сделана. Реши, останется ли запись верной и нужной в других чатах через месяц.

Ответь одним словом:
постоянное — кто пользователь и его близкие, его правила и предпочтения, люди, компании, поставщики, адреса, порядок работы, как устроен его проект;
разовое — касалось только той задачи: что сделать в одном документе и как он выглядит, событие на днях, поломка, имя файла, который был в той задаче.

Сомневаешься — постоянное.`,
  `The agent recorded this in its memory while going through a chat. Below are the entry and the user's words it was made from. Decide whether the entry will still be true and useful in other chats a month from now.

Answer with one word:
permanent: who the user and their family are, their rules and preferences, people, companies, suppliers, addresses, working order, how their project is set up;
temporary: it was only about that task: what to do in one document and how it looks, an event of those days, a breakdown, the name of a file that was in that task.

If in doubt, permanent.`,
);

const ABOUT = both(
  `Перед тобой запись из памяти агента и слова пользователя, из которых она сделана. О чём запись? Ответь одной буквой.

А — кто пользователь, его близкие, их особенности и вещи
Б — правило, привычка или предпочтение
В — человек, компания, поставщик, адрес, цена, срок, расписание, порядок работы
Г — как устроен проект: команда, порт, папка, название
Д — что сделать, добавить или как оформить в одном документе
Е — что сейчас сломано, не проходит или не работает; событие на днях
Ж — в каком файле лежали данные для той задачи или как назван её результат`,
  `Here is an entry from the agent's memory and the user's words it was made from. What is the entry about? Answer with one letter.

A: who the user is, their family, their traits and belongings
B: a rule, a habit or a preference
C: a person, a company, a supplier, an address, a price, a deadline, a schedule, a working order
D: how a project is set up: a command, a port, a folder, a name
E: what to do, add or how to format something in one document
F: what is broken, failing or not working now; an event of those days
G: which file held the data for that task or what its result is called`,
);

const SWAP = both(
  `В памяти агента есть старая запись, а позже стало известно новое. Найди в старой записи то, что новое отменяет: прежнюю должность того же человека, прежний адрес того же места, прежнюю цену, срок, порт или имя того же самого.

Ответь одним JSON:
{"about": "что именно говорит старая запись", "new_about": "что именно говорит новое", "was": "самый короткий кусок старой записи, который больше не верен: одно имя, число, адрес или слово, точно как в ней", "now": "чем заменить этот кусок, словами из нового"}

Всё остальное в старой записи останется как есть, поэтому в was не бери то, о чём новое молчит. Если новое о другом человеке, месте, предмете или деле, или старая запись остаётся верной, поставь "was": null.

Примеры:
Старая: Офис на Абая 10, вход со двора. Новое: Офис теперь на Сатпаева 3 → {"about": "адрес офиса", "new_about": "адрес офиса", "was": "Абая 10", "now": "Сатпаева 3"}
Старая: Офис на Абая 10, вход со двора. Новое: Склад на Сатпаева 3 → {"about": "адрес офиса", "new_about": "адрес склада", "was": null, "now": null}
Старая: Марат — водитель, звонить с утра. Новое: Водитель теперь Асет → {"about": "кто водитель", "new_about": "кто водитель", "was": "Марат", "now": "Асет"}
Старая: Марат — водитель. Новое: Марат ездит на «Газели» → {"about": "кем работает Марат", "new_about": "машина Марата", "was": null, "now": null}`,
  `The agent's memory has an old entry, and later something new became known. Find in the old entry what the new information cancels: the former position of the same person, the former address of the same place, the former price, deadline, port or name of the same thing.

Answer with a single JSON:
{"about": "what exactly the old entry says", "new_about": "what exactly the new information says", "was": "the shortest piece of the old entry that is no longer true: one name, number, address or word, exactly as in it", "now": "what to replace this piece with, in the words of the new information"}

Everything else in the old entry will stay as it is, so do not put into was anything the new information says nothing about. If the new information is about another person, place, thing or matter, or the old entry is still true, set "was": null.

Examples:
Old: The office is at 10 Abay Street, entrance from the yard. New: The office is now at 3 Satpayev Street → {"about": "office address", "new_about": "office address", "was": "10 Abay Street", "now": "3 Satpayev Street"}
Old: The office is at 10 Abay Street, entrance from the yard. New: The warehouse is at 3 Satpayev Street → {"about": "office address", "new_about": "warehouse address", "was": null, "now": null}
Old: Marat is the driver, call in the morning. New: The driver is now Aset → {"about": "who the driver is", "new_about": "who the driver is", "was": "Marat", "now": "Aset"}
Old: Marat is the driver. New: Marat drives a Gazelle → {"about": "what Marat does", "new_about": "Marat's car", "was": null, "now": null}`,
);

const STILL = both(
  `Перед тобой старая запись и то, что стало известно позже. Осталась ли старая запись верной целиком?

Ответь одним словом:
верна — новое о другом человеке, месте, предмете или деле, или только дополняет её;
устарела — новое называет другое значение того же самого: другую должность того же человека, другой адрес того же склада, другую цену того же товара.`,
  `Here are an old entry and what became known later. Is the old entry still completely true?

Answer with one word:
true: the new information is about another person, place, thing or matter, or only adds to it;
outdated: the new information gives another value of the same thing: another position of the same person, another address of the same warehouse, another price of the same product.`,
);

const FITS = both(
  `Агент поправил запись в памяти по словам пользователя. Проверь, сказал ли пользователь именно это.

Ответь одним словом:
да — новое значение стоит на своём месте: пользователь говорил о том же самом;
нет — пользователь говорил о другом: это значение не от того предмета, дела или человека.`,
  `The agent corrected an entry in its memory according to the user's words. Check whether this is what the user said.

Answer with one word:
yes: the new value is in its place: the user spoke about the same thing;
no: the user spoke about something else: this value belongs to another thing, matter or person.`,
);

interface Entry {
  text: string;
  target: MemoryTarget;
  /** Запись агента: человек её не писал, не правил и не возвращал. */
  own: boolean;
  /** Слова человека, из которых она сложилась, и когда он это сказал. */
  words: string;
  at: string;
  origin: MemoryOrigin;
}

interface Said {
  text: string;
  at: string;
  origin: MemoryOrigin;
}

export async function tidyMemory(o: TidyOptions, report: TidyReport): Promise<void> {
  const said = o.store.humanMessages().flatMap((item): Said[] => {
    const text = ownWords(item.text);
    const { threadId, turnId, id: itemId } = item;
    return text ? [{ text, at: item.createdAt, origin: { threadId, turnId, itemId, quote: text } }] : [];
  });
  const now = () => entries(o.memory, said);
  repeats(o.memory, now, report);
  for (const e of now()) if (e.own) await oneOff(o, e, report);
  await outdated(o, now, said, report);
  // после правки две записи могли сказать одно и то же
  repeats(o.memory, now, report);
}

/** Записи памяти вместе с тем, откуда они. */
function entries(memory: MemoryStore, said: Said[]): Entry[] {
  return memory.readAll().flatMap((f) =>
    f.entries.map((text): Entry => {
      const born = memory.bornIn(text);
      const words: string[] = [];
      let e = born;
      // правленая запись держится и на словах, из которых была прежняя
      for (let i = 0; e && i < 5; i++) {
        const turn = e.turnId;
        words.push(
          e.quote ??
            said
              .filter((s) => s.origin.turnId === turn)
              .map((s) => s.text)
              .join("\n"),
        );
        e = e.action === "replace" && e.entryBefore ? memory.bornIn(e.entryBefore) : undefined;
      }
      const item = said.find((s) => s.origin.itemId === born?.itemId);
      return {
        text,
        target: f.target,
        own: born?.source === "agent",
        words: words.filter(Boolean).reverse().join("\n"),
        at: item?.at ?? born?.at ?? "",
        origin: born
          ? {
              ...(born.threadId ? { threadId: born.threadId } : {}),
              ...(born.turnId ? { turnId: born.turnId } : {}),
              ...(born.itemId ? { itemId: born.itemId } : {}),
              ...(born.quote !== undefined ? { quote: born.quote } : {}),
            }
          : {},
      };
    }),
  );
}

const short = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}…` : text);

function remove(memory: MemoryStore, e: Entry, why: string, report: TidyReport): void {
  const r = memory.apply({ action: "remove", target: e.target, old_text: e.text }, { ...e.origin, why });
  if (!r.isError) report.removed.push({ text: e.text, why });
}

/** Запись, которую целиком повторяет другая. Человек сказал это сам или позже — остаётся его слово. */
function repeats(memory: MemoryStore, now: () => Entry[], report: TidyReport): void {
  for (;;) {
    const all = now();
    const pair = all.flatMap((a) => {
      if (!a.own) return [];
      const wider = all.find(
        (b) =>
          b !== a &&
          repeated(a.text, b.text) &&
          (!repeated(b.text, a.text) ||
            !b.own ||
            b.at > a.at ||
            (b.at === a.at && all.indexOf(b) < all.indexOf(a))),
      );
      return wider ? [{ a, wider }] : [];
    })[0];
    if (!pair) return;
    const before = report.removed.length;
    remove(
      memory,
      pair.a,
      say(`повтор: «${short(pair.wider.text)}»`, `repeats: “${short(pair.wider.text)}”`),
      report,
    );
    if (report.removed.length === before) return;
  }
}

/** Касалось одной задачи. Одному ответу модели не верим: нужен второй или признак в самих словах. */
async function oneOff(o: TidyOptions, e: Entry, report: TidyReport): Promise<void> {
  if (!e.words || asked(e.words) || repeating(e.text)) return;
  const about = say(
    `Запись: ${e.text}\n\nСлова пользователя:\n${e.words}`,
    `Entry: ${e.text}\n\nThe user's words:\n${e.words}`,
  );
  if (!/^\W*(разов|temporary)/i.test(plain(await o.ask(inLang(ONCE), about, 12)))) return;
  if (
    !onlyNow(e.text, e.words) &&
    !say(/^\W*[дежde](?!\p{L})/iu, /^\W*[efg](?!\p{L})/iu).test(plain(await o.ask(inLang(ABOUT), about, 4)))
  )
    return;
  remove(o.memory, e, say("касалось только одной задачи", "was only about one task"), report);
}

const plain = (answer: string) => answer.replace(/[*«"]/g, "").trim();

/** Позже человек сказал другое, а запись осталась прежней. */
async function outdated(o: TidyOptions, now: () => Entry[], said: Said[], report: TidyReport): Promise<void> {
  for (const { text } of now()) {
    // запись по пути меняется, поэтому каждый раз берём её нынешний вид
    let e = now().find((x) => x.text === text);
    if (!e?.own) continue;
    const at = e.at;
    const newer: Array<Said & { entry?: string }> = [
      ...now()
        .filter((b) => b.at > at && b.text !== text && related(b.text, text))
        .map((b) => ({ text: b.text, at: b.at, origin: b.origin, entry: b.text })),
      ...said
        .filter((s) => s.at > at)
        .flatMap((s) => changesIn(s.text, text).map((t) => ({ ...s, text: t })))
        .slice(-MAX_LATER),
    ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    for (const n of newer) {
      const next = await renewed(o, e, n);
      if (!next) continue;
      const why = say(`изменилось: «${short(n.text)}»`, `changed: “${short(n.text)}”`);
      // новое значение уже есть отдельной записью, и больше прежняя ничего не говорила
      if (n.entry && repeated(next, n.entry)) {
        remove(o.memory, e, why, report);
        break;
      }
      const r = o.memory.apply(
        { action: "replace", target: e.target, old_text: e.text, text: next },
        { ...n.origin, why },
      );
      if (r.isError) continue;
      report.changed.push({ was: e.text, text: next, why });
      e = now().find((x) => x.text === next);
      if (!e) break;
    }
  }
}

/** Запись с новым значением; null — менять нечего. Место показывает модель, правит и сверяет код. */
async function renewed(o: TidyOptions, e: Entry, n: Said): Promise<string | null> {
  const answer = await o.ask(
    inLang(SWAP),
    say(`Старая: ${e.text}\nНовое: ${n.text}`, `Old: ${e.text}\nNew: ${n.text}`),
    200,
  );
  let v: { was?: unknown; now?: unknown };
  try {
    v = JSON.parse(answer.slice(answer.indexOf("{"), answer.indexOf("}") + 1)) as typeof v;
  } catch {
    return null;
  }
  if (typeof v?.was !== "string" || typeof v.now !== "string") return null;
  const next = swapped(e.text, v.was, v.now, n.text);
  if (!next || next.length > MAX_ENTRY) return null;
  const still = plain(
    await o.ask(
      inLang(STILL),
      say(
        `Старая запись: ${e.text}\n\nСтало известно: ${n.text}`,
        `Old entry: ${e.text}\n\nIt became known: ${n.text}`,
      ),
      8,
    ),
  );
  if (!/^\W*(устар|outdated)/i.test(still)) return null;
  // значение могло встать не туда: «собирают командой berkut-7»
  const fits = plain(
    await o.ask(
      inLang(FITS),
      say(
        `Было: ${e.text}\nСтало: ${next}\n\nПользователь сказал: ${n.text}`,
        `Was: ${e.text}\nNow: ${next}\n\nThe user said: ${n.text}`,
      ),
      4,
    ),
  );
  return /^\W*(да|yes)(?!\p{L})/iu.test(fits) ? next : null;
}

/** Когда навыком последний раз пользовались; правка тоже считается. Выбранные человеком не в счёт. */
function skillsIdle(store: SessionStore, skills: SkillStore, now: Date): Map<string, number> {
  const uses = store.skillUses();
  return new Map(
    [...skills.agentOwned()].flatMap(([name, last]) => {
      if (skills.chosen(name)) return [];
      const used = Date.parse(uses.get(name) ?? last.at);
      return [[name, now.getTime() - Math.max(used, Date.parse(last.at))] as const];
    }),
  );
}

/** Сколько дней своим навыком не пользовались; меньше двух недель — ещё не о чем говорить. */
export function staleSkills(store: SessionStore, skills: SkillStore, now: Date): Map<string, number> {
  return new Map(
    [...skillsIdle(store, skills, now)].flatMap(([name, idle]) =>
      idle >= SKILL_STALE ? [[name, Math.floor(idle / DAY)] as const] : [],
    ),
  );
}

export function tidySkills(o: TidyOptions, report: TidyReport): void {
  const { skills } = o;
  if (!skills) return;
  for (const [name, idle] of skillsIdle(o.store, skills, o.now))
    if (
      idle >= SKILL_ARCHIVE &&
      skills.archive(
        name,
        say(`не был нужен ${Math.floor(idle / DAY)} дней`, `not needed for ${Math.floor(idle / DAY)} days`),
      )
    )
      report.archived.push(name);
}
