import type { Item } from "@harness/protocol";
import { describe, expect, it } from "vitest";
import { councilAnswers, councilProgress, describeStep } from "./steps.js";

type ToolCall = Extract<Item, { type: "toolCall" }>;
const step = (over: Partial<ToolCall>): ToolCall => ({
  id: "itm_1",
  threadId: "thr_1",
  turnId: "trn_1",
  createdAt: "2026-12-27T00:00:00.000Z",
  type: "toolCall",
  callId: "c",
  tool: "council",
  arguments: '{"answers":3}',
  status: "running",
  ...over,
});

describe("«Консилиум» в ленте (S-04)", () => {
  it("идёт — какой ответ пишется, готов — сколько было", () => {
    expect(describeStep(step({}))).toMatchObject({ verb: "Собирает консилиум", target: "", note: "" });
    expect(councilProgress("Пишу ответ 2 из 3\nПишу ответ 3 из 3\n")).toBe("ответ 3 из 3");
    expect(councilProgress("")).toBe("");
    expect(describeStep(step({ status: "completed", metadata: { answers: 3 } }))).toMatchObject({
      verb: "Собрал консилиум",
      note: "3 ответа",
    });
  });

  it("в подробностях — сами ответы, без указаний для модели", () => {
    const report =
      "Независимых ответов: 2.\n\n### Ответ 2\nПять\n\n### Что сделать\nСначала режь\n\n### Ответ 3\nШесть\n\n### Что сделать\nСравни все ответы.";
    expect(councilAnswers(report)).toBe(
      "### Ответ 2\nПять\n\n### Что сделать\nСначала режь\n\n### Ответ 3\nШесть",
    );
  });
});
