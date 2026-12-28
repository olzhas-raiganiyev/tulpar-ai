import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectWebSocket, lang, RpcClient, setLang } from "@harness/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { call, FakeModel } from "./__tests__/fakes.js";
import { claimsDone, claimsNoNeed, wantedWork } from "./done-check.js";
import {
  alike,
  asked,
  changesIn,
  covered,
  notSaid,
  onlyNow,
  ownWords,
  related,
  repeating,
  swapped,
} from "./learn-words.js";
import { type Daemon, startDaemon } from "./server/daemon.js";
import { builtinSkillsDir, SkillStore } from "./skills.js";

const CYRILLIC = /[а-яё]/i;
let home: string;
let project: string;
let daemon: Daemon | undefined;
let client: RpcClient | undefined;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "harness-lang-"));
  project = join(home, "project");
  mkdirSync(project);
});
afterEach(async () => {
  client?.close();
  await daemon?.stop();
  client = daemon = undefined;
  setLang("ru");
  rmSync(home, { recursive: true, force: true });
});

async function start(model: FakeModel) {
  daemon = await startDaemon({ home, baseUrl: "http://127.0.0.1:9/v1", harness: { client: model } });
  const c = new RpcClient(await connectWebSocket(`${daemon.info.url}?ticket=${daemon.info.ticket}`));
  client = c;
  const { store } = daemon.harness;
  const send = async (threadId: string, text: string) => {
    const { turnId } = await c.request("turn/start", { threadId, text, mode: "queue" });
    await expect
      .poll(() => store.listTurns(threadId).find((t) => t.id === turnId)?.status, { timeout: 10_000 })
      .toBe("completed");
  };
  return { c, store, send };
}

describe("язык агента (P7-05)", () => {
  it("английское окно: модель не видит ни одной русской буквы, выбор переживает перезапуск", async () => {
    let step = 0;
    const model = new FakeModel(() =>
      step++ === 0
        ? { toolCalls: [call("read_file", { path: "missing.txt" })] }
        : { text: "There is no such file." },
    );
    const { c, store, send } = await start(model);
    await c.request("settings/write", { lang: "en", person: { name: "Sam", form: "informal" } });
    const { thread } = await c.request("thread/start", { cwd: project, web: true });
    await send(thread.id, "What is in missing.txt?");
    const seen = JSON.stringify(model.requests).replace(/in Russian «ты»[^.]*\./g, "");
    expect(model.requests.length).toBeGreaterThan(1);
    expect(model.requests[0]?.tools?.length).toBeGreaterThan(10);
    expect(/.{0,80}[а-яё].{0,40}/i.exec(seen)?.[0]).toBeUndefined();
    // ответ инструмента пришёл из отдельного процесса
    const answer = store.history(thread.id).find((e) => e.item.type === "toolCall")?.item;
    expect(answer).toMatchObject({ content: expect.not.stringMatching(CYRILLIC) });

    expect(JSON.parse(readFileSync(join(home, "config.json"), "utf8"))).toMatchObject({ lang: "en" });
    client?.close();
    await daemon?.stop();
    setLang("ru");
    await start(new FakeModel(() => ({ text: "ok" })));
    expect(lang()).toBe("en");
  });

  it("язык сменили в открытом чате: указания новые, переписка прежняя; обратно — те же, что были", async () => {
    const model = new FakeModel(() => ({ text: "Ок." }));
    const { c, send } = await start(model);
    const { thread } = await c.request("thread/start", { cwd: project });
    const system = () => {
      const r = model.requests.at(-1);
      return { system: r?.messages[0]?.content, tools: r?.tools };
    };
    await send(thread.id, "Привет");
    const russian = system();
    expect(russian.system).toMatch(CYRILLIC);
    await c.request("settings/write", { lang: "en" });
    await send(thread.id, "Ещё раз");
    expect(JSON.stringify(system())).not.toMatch(CYRILLIC);
    expect(model.requests.at(-1)?.messages.map((m) => m.content)).toContain("Привет");
    await c.request("settings/write", { lang: "ru" });
    await send(thread.id, "И ещё");
    expect(system()).toEqual(russian);
  });

  it("не тот язык в файле или его нет — остаётся русский", async () => {
    writeFileSync(join(home, "config.json"), '{"lang": "kk"}');
    await start(new FakeModel(() => ({ text: "ok" })));
    expect(lang()).toBe("ru");
  });

  it("встроенные навыки переведены все, путь у них прежний", () => {
    const skills = new SkillStore({ dir: join(home, "own"), builtin: builtinSkillsDir() });
    const russian = skills.all(project).map((s) => s.path);
    setLang("en");
    const all = skills.all(project);
    expect(all.map((s) => s.path)).toEqual(russian);
    expect(all).toHaveLength(11);
    for (const s of all) {
      expect(`${s.name}: ${s.description}`).not.toMatch(CYRILLIC);
      const body = skills.body(s);
      expect(body).not.toMatch(CYRILLIC);
      expect(body).not.toContain("SKILL.en.md");
      expect(body).toContain("## Verification");
    }
  });
});

describe("английские записи памяти", () => {
  const said = "I run a small bakery in Leeds with Maria, we open at 7 and deliver bread to twelve cafes.";

  it("свои слова в других формах — можно, выдуманное — нет", () => {
    expect(notSaid("The user runs a bakery in Leeds", said)).toBeNull();
    expect(notSaid("The bakery opens at 7", said)).toBeNull();
    expect(notSaid("The user runs a bakery in York", said)).toBe("York");
    expect(notSaid("The bakery opens at 8", said)).toBe("8");
    expect(notSaid("Bakery partner is Marta", said)).toBe("Marta");
    expect(notSaid("Bakery site: leeds-bread.com", said)).toBe("leeds-bread.com");
    expect(notSaid("Suppliers must send invoices monthly", said)).not.toBeNull();
    expect(notSaid("Delivers bread to 12 cafes", "We deliver bread to 12 cafes")).toBeNull();
    expect(notSaid("Budget is 20000", "Our budget is 20,000")).toBeNull();
  });

  it("похожие слова не путаются, отрицание меняет смысл", () => {
    expect(related("Mail server is on port 25", "The main hall has 25 chairs")).toBe(false);
    expect(alike("Reports go out on Fridays", "The report goes out on Friday")).toBe(true);
    expect(alike("Their son eats fish", "Their son does not eat fish")).toBe(false);
    expect(covered("Likes short answers", "The user likes short answers with tables")).toBe(true);
    expect(covered("Likes long answers", "The user likes short answers")).toBe(false);
  });

  it("на один раз, насовсем, просьба запомнить и перемена", () => {
    expect(onlyNow("Make the letter formal", "Make this letter formal just this once")).toBe(true);
    expect(onlyNow("Letters are formal", "Our letters are always formal")).toBe(false);
    expect(repeating("The report is due every Friday")).toBe(true);
    expect(asked("Remember that I am allergic to nuts")).toBe(true);
    expect(asked("I don't remember the name")).toBe(false);
    expect(changesIn("The office has moved to Hill Street.", "The office is on Mill Road")).toHaveLength(1);
    expect(
      swapped("The office is on Mill Road", "Mill Road", "Hill Street", "The office moved to Hill Street"),
    ).toBe("The office is on Hill Street");
  });

  it("пароли убираются, рассказ о паролях остаётся", () => {
    setLang("en");
    expect(ownWords("The wifi password is sunshine, tell the guests")).toBe(
      "The wifi password is [password removed], tell the guests",
    );
    expect(ownWords("password: hunter")).toBe("password: [password removed]");
    expect(ownWords("The password is stored in the safe")).toBe("The password is stored in the safe");
    expect(ownWords("Reply to this letter:\nDear customer, remember to pay")).toBe(
      "Reply to this letter:\n[pasted text removed]",
    );
  });
});

describe("язык ответа (BUG-068)", () => {
  it("после инструмента модели напоминают язык человека, только если он не язык окна", async () => {
    const model = new FakeModel((req) =>
      req.messages.at(-1)?.role === "user" && !String(req.messages.at(-1)?.content).startsWith("[Note")
        ? { toolCalls: [call("read_file", { path: "missing.txt" })] }
        : { text: "ok" },
    );
    const { c, store, send } = await start(model);
    const { thread } = await c.request("thread/start", { cwd: project });
    const notes = () =>
      model.requests.splice(0).map((r) => {
        const text = String(r.messages.at(-1)?.content);
        return text.startsWith("[Note") ? text : "";
      });
    await send(thread.id, "Прочитай missing.txt");
    expect(notes()).toEqual(["", ""]);
    await send(thread.id, "Now read the notes file, please");
    expect(notes()).toEqual(["", expect.stringContaining("Now read the notes file, please”")]);
    await send(thread.id, "ok");
    expect(notes()[1]).toContain("not in Russian");
    await c.request("settings/write", { lang: "en" });
    await send(thread.id, "ok");
    expect(notes()).toEqual(["", ""]);
    await send(thread.id, "а теперь notes.txt");
    expect(notes()[1]).toContain("not in English");
    expect(JSON.stringify(store.history(thread.id))).not.toContain("[Note from the app");
  });
});

describe("английское «готово»", () => {
  it("сказанное о сделанном видно, советы и отказы — нет", () => {
    for (const t of [
      "Done.",
      "I've updated the address in contacts.md.",
      "I’ve set the port to 8080.",
      "The address has been updated.",
      "The file is now ready.",
      "All done! The report was saved.",
      "Successfully renamed the folder.",
    ])
      expect([t, claimsDone(t)]).toEqual([t, true]);
    for (const t of [
      "The file has not been updated.",
      "Set the oven to 180 degrees.",
      "Put the milk in first.",
      "The supplier updated the prices.",
      "I can update the address if you want.",
    ])
      expect([t, claimsDone(t)]).toEqual([t, false]);
    expect(claimsNoNeed("The address is already correct, no changes needed.")).toBe(true);
    expect(claimsNoNeed("There is nothing to change.")).toBe(true);
    expect(wantedWork("Work.")).toBe(true);
    expect(wantedWork("text")).toBe(false);
  });
});
