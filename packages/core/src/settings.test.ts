import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectWebSocket, RpcClient } from "@harness/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { learnTimes, loadLearnOptions, saveLearn } from "./learn.js";
import { type Daemon, startDaemon } from "./server/daemon.js";

let home: string;
let config: string;
let daemon: Daemon | undefined;
let client: RpcClient | undefined;
const saved = () => JSON.parse(readFileSync(config, "utf8"));

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "harness-settings-"));
  config = join(home, "config.json");
});
afterEach(async () => {
  client?.close();
  await daemon?.stop();
  client = daemon = undefined;
  rmSync(home, { recursive: true, force: true });
});

async function open(harness = {}): Promise<RpcClient> {
  client?.close();
  await daemon?.stop();
  const model = {
    // до модели здесь не доходит: чатов нет
    stream: () => {
      throw new Error("не нужен");
    },
    chat: () => Promise.reject(new Error("не нужен")),
  };
  daemon = await startDaemon({
    home,
    baseUrl: "http://127.0.0.1:9/v1",
    harness: { client: model as never, ...harness },
  });
  client = new RpcClient(await connectWebSocket(`${daemon.info.url}?ticket=${daemon.info.ticket}`));
  return client;
}

describe("страница настроек (P7-01)", () => {
  it("разбор чатов выключается и включается без перезапуска, выбор остаётся после него", async () => {
    writeFileSync(config, JSON.stringify({ baseUrl: "http://x", permission: { bash: "ask" } }));
    let c = await open();
    expect(await c.request("settings/read", {})).toEqual({
      learn: true,
      server: "http://127.0.0.1:9/v1",
    });
    expect((await c.request("memory/read", {})).learn).toBeDefined();

    expect((await c.request("settings/write", { learn: false })).learn).toBe(false);
    expect(daemon?.harness.learner?.enabled).toBe(false);
    expect((await c.request("memory/read", {})).learn).toBeUndefined();
    expect(saved()).toEqual({ baseUrl: "http://x", permission: { bash: "ask" }, learn: false });

    c = await open();
    expect((await c.request("settings/read", {})).learn).toBe(false);
    expect((await c.request("settings/write", { learn: true })).learn).toBe(true);
    expect(daemon?.harness.learner?.enabled).toBe(true);
    expect(saved().learn).toBe(true);
  });

  it("пустая правка ничего не пишет", async () => {
    const c = await open();
    await c.request("settings/write", {});
    expect(() => saved()).toThrow();
  });

  it("битый config.json не затирается, и настройка остаётся прежней", async () => {
    const c = await open();
    writeFileSync(config, "{ permission: ");
    await expect(c.request("settings/write", { learn: false })).rejects.toThrow("повреждён");
    expect(readFileSync(config, "utf8")).toBe("{ permission: ");
    expect((await c.request("settings/read", {})).learn).toBe(true);
  });

  it("без памяти разбора нет: выключателя тоже", async () => {
    const c = await open({ memory: false });
    expect((await c.request("settings/read", {})).learn).toBeUndefined();
    await expect(c.request("settings/write", { learn: true })).rejects.toThrow("Память выключена");
  });

  it("своё время ожидания переживает выключатель", () => {
    writeFileSync(config, '{"learn": {"afterMinutes": 30}}');
    saveLearn(home, false);
    expect(loadLearnOptions(home)).toBe(false);
    expect(learnTimes(home).afterMs).toBe(30 * 60_000);
    saveLearn(home, true);
    expect(loadLearnOptions(home)).toMatchObject({ afterMs: 30 * 60_000 });
    expect(saved()).toEqual({ learn: { afterMinutes: 30, enabled: true } });
  });

  it("выключатель виден в журнале", async () => {
    const c = await open();
    await c.request("settings/write", { learn: false });
    const { entries } = await c.request("log/list", { group: "actions", limit: 100 });
    expect(entries).toContainEqual(
      expect.objectContaining({ kind: "action", action: "settings", value: "learnOff" }),
    );
  });
});
