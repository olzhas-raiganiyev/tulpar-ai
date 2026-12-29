import { both, inLang, say } from "@harness/protocol";
import type { LostFile } from "./snapshots.js";

/**
 * Предупреждение о пропавших файлах (BUG-033): модель получает его вместе с результатом команды,
 * окно — в `metadata.lost` того же вызова.
 */

const TITLES: Record<LostFile["kind"], string> = {
  deleted: both("удалены", "deleted"),
  overwritten: both("затёрты другим файлом", "overwritten with another file"),
  emptied: both("стали пустыми", "became empty"),
};
const SHOWN = 10;
const KEPT = 100;

/** Имя файла задаёт кто угодно: переводы строк в нём не должны выглядеть как текст харнесса. */
const safe = (path: string) => JSON.stringify(path).slice(1, -1).slice(0, 200);

export function lostNotice(lost: LostFile[]): string {
  const lines = (Object.keys(TITLES) as LostFile["kind"][]).flatMap((kind) => {
    const of = lost.filter((f) => f.kind === kind);
    if (!of.length) return [];
    const rest =
      of.length > SHOWN ? say(` и ещё ${of.length - SHOWN}`, ` and ${of.length - SHOWN} more`) : "";
    const names = of.slice(0, SHOWN).map((f) => say(`«${safe(f.path)}»`, `“${safe(f.path)}”`));
    return [`- ${inLang(TITLES[kind])} (${of.length}): ${names.join(", ")}${rest}`];
  });
  return [
    say(
      `[Проверка файлов: после этой команды пропало содержимое файлов: ${lost.length}. Копий в папке нет.`,
      `[File check: after this command the contents of files were lost: ${lost.length}. There are no copies in the folder.`,
    ),
    ...lines,
    say(
      "Если пользователь об этом просил — продолжай. Если нет — команда сработала не так, как ты ожидал: не строй " +
        "догадок о потерянном, проверь папку и в ответе прямо скажи, какие файлы пропали. " +
        "Вернуть их может пользователь кнопкой «Откатить».]",
      "If the user asked for this, continue. If not, the command did not do what you expected: do not guess what was lost, check the folder and say plainly in your reply which files are gone. The user can bring them back with the “Revert” button.]",
    ),
  ].join("\n");
}

export function lostMetadata(lost: LostFile[], back: LostFile[]): Record<string, unknown> {
  return {
    ...(lost.length
      ? { lost: { count: lost.length, files: lost.slice(0, KEPT).map(({ path, kind }) => ({ path, kind })) } }
      : {}),
    ...(back.length ? { restored: back.map((f) => f.path) } : {}),
  };
}
