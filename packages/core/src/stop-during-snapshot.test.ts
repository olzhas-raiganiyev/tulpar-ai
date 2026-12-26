import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { call, FakeModel, makeTools } from "./__tests__/fakes.js";
import { MSG_INTERRUPTED_BEFORE, Runner } from "./runner.js";
import { Snapshots } from "./snapshots.js";
import { SessionStore } from "./store/store.js";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "harness-stop-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

it("«Стоп» во время снимка перед правкой: файл не тронут, служба жива (BUG-064)", async () => {
  const store = new SessionStore({ path: ":memory:" });
  let ran = 0;
  const tools = makeTools({
    write_file: {
      // так отвечает воркер файлов, если его позвали после остановки
      run: async () => {
        ran++;
        throw Object.assign(new Error("Прервано"), { name: "AbortError" });
      },
    },
  });
  const snapshots = new Snapshots({ dir: tmp() });
  const take = snapshots.take.bind(snapshots);
  let shots = 0;
  snapshots.take = async (cwd) => {
    const tree = await take(cwd);
    if (++shots === 2) runner.interrupt(thread.id); // первый снимок — начало хода, второй — перед правкой
    return tree;
  };
  const model = new FakeModel([{ toolCalls: [call("write_file", { path: "a.txt", content: "x" })] }]);
  const runner: Runner = new Runner({ store, model, tools, systemPrompt: "s", snapshots });
  runner.start();
  const thread = store.createThread({ cwd: tmp(), model: "m" });
  runner.submit(thread.id, { text: "запиши" });
  await runner.idle();
  expect(shots).toBe(2);
  expect(ran).toBe(0);
  const item = store.history(thread.id).findLast((h) => h.item.type === "toolCall")?.item;
  expect(item).toMatchObject({ status: "failed", content: MSG_INTERRUPTED_BEFORE });
  expect(store.activeTurn(thread.id)).toBeUndefined();
});
