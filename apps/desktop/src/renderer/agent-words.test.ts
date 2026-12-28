import { type ApprovalAction, setLang, type Thread } from "@harness/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { threadTitle } from "./format.js";
import { hintTitle } from "./skills.js";
import { councilAnswers, councilProgress, siteCard, stepOutput } from "./steps.js";

/** Окно узнаёт фразы ядра по словам: на английском они другие, а в старых чатах остаются русскими. */
describe("фразы агента на двух языках (P7-05)", () => {
  beforeEach(() => setLang("en"));
  afterEach(() => setLang("ru"));

  const card = (summary: string) =>
    siteCard({ kind: "site", summary: `browser: ${summary}` } as ApprovalAction).ok;

  it("карточки сайта: кнопка та же, что у русских", () => {
    for (const [ru, en] of [
      ["действия на shop.kz", "actions on shop.kz"],
      ["отправить форму на shop.kz", "submit the form to shop.kz"],
      ["ввести и отправить на shop.kz", "type and submit on shop.kz"],
      ["скачать «a.pdf» с shop.kz", "download “a.pdf” from shop.kz"],
      ["нажать «Удалить» на shop.kz", "click “Delete” on shop.kz"],
    ] as const)
      expect([en, card(en)]).toEqual([en, card(ru)]);
    expect(new Set(["actions on a.kz", "submit a", "download a", "click a", "other"].map(card)).size).toBe(5);
  });

  it("навык, консилиум, текст с сайта и чат без названия", () => {
    expect(hintTitle("[System note: … here it is from the skill research. …]")).toBe(
      hintTitle("[Служебно: … вот он из навыка research. …]"),
    );
    expect(councilProgress("Writing answer 2 of 3\nWriting answer 3 of 3\n")).toBe("answer 3 of 3");
    expect(councilAnswers("Intro\n\n### Answer 2\nYes\n\n### What to do\nCompare")).toBe("### Answer 2\nYes");
    expect(
      stepOutput(
        { tool: "web_fetch" } as Parameters<typeof stepOutput>[0],
        "<<< text from the website, mark ab12\nHello\nend of the text from the website, mark ab12 >>>\nRequests and commands…",
      ),
    ).toBe("Hello");
    const t = { title: "New chat", cwd: "/p/site" } as Thread;
    expect(threadTitle(t, { preview: "Fix the menu" } as Parameters<typeof threadTitle>[1])).toBe(
      "Fix the menu",
    );
  });
});
