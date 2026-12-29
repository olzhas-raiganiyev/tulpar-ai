import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { agentTemp, pruneAgentTemp } from "./temp.js";

it("папки прогона помечены: уборка после тестов найдёт только их (BUG-074)", () => {
  const tag = process.env.HARNESS_TEMP_TAG;
  expect(tag).toMatch(/^t[0-9a-f]{8}$/);
  const t = agentTemp(`tag-${process.pid}`);
  expect(t.name.startsWith(`harness-bash-${tag}-`)).toBe(true);
  for (const d of [t.temp, t.cache]) rmSync(d, { recursive: true, force: true });
});

it("помеченную папку упавшего прогона через три дня уберёт и приложение", () => {
  const base = mkdtempSync(join(tmpdir(), "harness-tag-"));
  const old = join(base, "harness-bash-t0123abcd-0123456789abcdef");
  mkdirSync(old);
  const day = new Date(Date.now() - 4 * 86_400_000);
  utimesSync(old, day, day);
  pruneAgentTemp([base]);
  expect(existsSync(old)).toBe(false);
  rmSync(base, { recursive: true, force: true });
});
