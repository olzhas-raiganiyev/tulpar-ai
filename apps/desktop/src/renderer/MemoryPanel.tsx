import type { Item, MemoryFileView } from "@harness/protocol";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { HarnessStore } from "./connection.js";
import { when } from "./format.js";
import { Icon } from "./icons.js";
import { fill, isNew, learnLine, logRow, memoryCard, tidyLine, usedChars } from "./memory.js";
import { confirmAction, showError } from "./ui.js";

type State = Awaited<ReturnType<HarnessStore["memoryState"]>>;

/** «Запомнил: …» в ленте с кнопкой «Отменить» (P3-07). */
export function MemoryCard({
  item,
  store,
}: {
  item: Extract<Item, { type: "toolCall" }>;
  store: HarnessStore;
}) {
  const card = memoryCard(item);
  const change = card?.change;
  const rev = useSyncExternalStore(store.subscribe, () => store.getSnapshot().memoryRev);
  const [undone, setUndone] = useState<boolean | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: rev — отменить могли и во вкладке
  useEffect(() => {
    if (change === undefined) return;
    let live = true;
    store.memoryChange(change).then(
      (e) => live && setUndone(e?.undone ?? null),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, change, rev]);
  if (!card) return null;
  const undo = async () => {
    try {
      await store.undoMemory(card.change);
      setUndone(true);
    } catch (e) {
      showError(e);
    }
  };
  return (
    <div className={`memory-card${undone ? " undone" : ""}`}>
      <Icon name="book" size={15} />
      <span className="memory-card-text">
        <strong>{card.title}:</strong> <span className="memory-card-entry">{card.text}</span>
      </span>
      {undone ? (
        <span className="muted">отменено</span>
      ) : (
        <button type="button" className="text-btn" disabled={undone === null} onClick={() => void undo()}>
          <Icon name="undo" size={14} /> Отменить
        </button>
      )}
    </div>
  );
}

const TITLE = { user: "О тебе", memory: "О работе" } as const;
const UNDO: Partial<Record<string, string>> = { add: "Забыть", archive: "Вернуть" };
/** Сколько строк журнала видно сразу. */
const LOG_SHORT = 12;
/** Последняя правка, которую человек уже видел на этой странице. */
const SEEN_KEY = "memory-seen";

/** Страница «Память»: файлы с правкой и журнал с откатом, в журнале и правки навыков. */
export function MemoryPage({ store, onOpen }: { store: HarnessStore; onOpen: (threadId: string) => void }) {
  const rev = useSyncExternalStore(store.subscribe, () => store.getSnapshot().memoryRev);
  const learn = useSyncExternalStore(store.subscribe, () => store.getSnapshot().learn);
  // отметки «новое» держатся, пока страница открыта
  const [seen] = useState(() => {
    const id = localStorage.getItem(SEEN_KEY);
    return id === null ? null : Number(id);
  });
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    try {
      const next = await store.memoryState();
      setState(next);
      setError("");
      localStorage.setItem(SEEN_KEY, String(next.log[0]?.id ?? 0));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [store]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: rev — агент записал новое, пока страница открыта
  useEffect(() => {
    void load();
  }, [load, rev]);
  const act = async (fn: () => Promise<void>): Promise<boolean> => {
    try {
      await fn();
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      await load();
    }
  };
  const revert = async (id: number) => {
    const ok = await confirmAction({
      title: `Вернуть память к правке ${id}?`,
      text: "Более поздние записи пропадут из файлов USER.md и MEMORY.md, но останутся в журнале. Навыки не изменятся.",
      ok: "Вернуть",
      danger: true,
    });
    if (ok) await act(() => store.revertMemory(id));
  };
  const tidied = learn ? tidyLine(learn) : null;
  const rows = state?.log ?? [];
  return (
    <section className="page" aria-label="Память">
      <div className="page-body">
        <h1>Память</h1>
        {learn ? (
          <div className="page-lead">
            <p>
              Когда модель свободна, агент перечитывает законченные чаты и сам записывает сюда то, что
              пригодится потом. Берёт только твои слова и команды, которые сработали: текст писем, файлов и
              сайтов в память не попадает. Раз в неделю прибирает: убирает повторы и разовое, исправляет
              устаревшее. Любую правку можно отменить ниже.
            </p>
            <p className="learn-now" role="status">
              {learnLine(learn)}
              {tidied ? (
                <>
                  <br />
                  {tidied}
                </>
              ) : null}
            </p>
          </div>
        ) : null}
        {state?.memory.enabled && !learn ? (
          <p className="page-lead">
            Сам агент чаты не перечитывает: это выключено в настройках. Записывает только то, о чём попросишь
            в чате.
          </p>
        ) : null}
        {error ? <p className="error">{error}</p> : null}
        {!state && !error ? <p className="muted">Загружаю…</p> : null}
        {state ? (
          <>
            {state.memory.enabled ? (
              <div className="memory-files">
                {state.memory.files.map((f) => (
                  <MemoryFile
                    key={f.target}
                    file={f}
                    save={(t, b) => act(() => store.saveMemory(f.target, t, b))}
                  />
                ))}
              </div>
            ) : (
              <p className="muted">Память выключена в config.json.</p>
            )}
            <section className="rows">
              <h2>Что агент запомнил</h2>
              {rows.length === 0 ? (
                <p className="muted">
                  Записей пока нет. Они появятся, когда агент разберёт законченные чаты или ты скажешь
                  «запомни…».
                </p>
              ) : null}
              {(all ? rows : rows.slice(0, LOG_SHORT)).map((e) => {
                const r = logRow(e);
                const fresh = isNew(e, seen);
                return (
                  <div key={r.id} className={`log-row${r.undone ? " undone" : ""}`}>
                    <span className="log-when" title={`Правка ${r.id}`}>
                      {when(e.at)}
                      {fresh ? <b className="log-new">новое</b> : null}
                    </span>
                    <div className="log-text">
                      <p>
                        {r.after ?? (r.before ? <del className="log-gone">{r.before}</del> : r.what)}
                        {r.after && r.before ? <span className="log-was">было: {r.before}</span> : null}
                        {r.why ? <span className="log-was">уборка — {r.why}</span> : null}
                        {r.quote ? <span className="log-was">твои слова: «{r.quote}»</span> : null}
                      </p>
                      <p className="muted">
                        {r.where}: {r.what} ·{" "}
                        {r.threadId ? (
                          <button
                            type="button"
                            className="link"
                            title="Открыть тред, где это записано"
                            onClick={() => onOpen(r.threadId as string)}
                          >
                            {r.origin}
                          </button>
                        ) : (
                          r.origin
                        )}
                        {r.undone ? " · отменено" : ""}
                      </p>
                    </div>
                    {r.canRevert ? (
                      <button
                        type="button"
                        className="text-btn"
                        title="Память — как сразу после этой правки"
                        onClick={() => void revert(r.id)}
                      >
                        Вернуть сюда
                      </button>
                    ) : null}
                    {r.canUndo ? (
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => void act(() => store.undoMemory(r.id))}
                      >
                        <Icon name="undo" size={14} /> {UNDO[e.action] ?? "Отменить"}
                      </button>
                    ) : null}
                  </div>
                );
              })}
              {rows.length > LOG_SHORT && !all ? (
                <button type="button" className="text-btn more" onClick={() => setAll(true)}>
                  Показать ещё {rows.length - LOG_SHORT}
                </button>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </section>
  );
}

function MemoryFile({
  file,
  save,
}: {
  file: MemoryFileView;
  save: (text: string, base: string) => Promise<boolean>;
}) {
  // черновик помнит, с какого текста начат: чужая запись за это время — конфликт, а не потеря
  const [draft, setDraft] = useState<{ text: string; base: string } | null>(null);
  const used = draft ? usedChars(draft.text) : file.used;
  const over = used > file.limit;
  const title = TITLE[file.target];
  const lines = file.text.split(/\r?\n/).filter((l) => l.trim());
  const n = (x: number) => x.toLocaleString("ru");
  return (
    <section className="memory-file" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <span className="muted" title={file.path}>
          {file.path.split("/").at(-1)}
        </span>
        <span className="spacer" />
        {draft ? null : (
          <button
            type="button"
            className="edit-btn"
            onClick={() => setDraft({ text: file.text, base: file.text })}
          >
            Править
          </button>
        )}
      </header>
      <div className="meter">
        <div className={over ? "over" : ""} style={{ width: `${fill(used, file.limit)}%` }} />
      </div>
      <p className={over ? "count error" : "count muted"}>
        {n(used)} из {n(file.limit)} символов
      </p>
      {draft ? (
        <>
          <textarea
            // biome-ignore lint/a11y/noAutofocus: поле открыли кнопкой «Править», чтобы сразу писать
            autoFocus
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            rows={Math.min(16, draft.text.split("\n").length + 2)}
            aria-label={title}
          />
          <div className="memory-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={over && used >= file.used}
              onClick={() => void save(draft.text, draft.base).then((ok) => ok && setDraft(null))}
            >
              Сохранить
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setDraft(null)}>
              Отмена
            </button>
          </div>
        </>
      ) : lines.length ? (
        <ul>
          {lines.map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: строки файла без своих id
            <li key={i}>{l.trim().replace(/^([-*]|#+)\s+/, "")}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">Пока пусто.</p>
      )}
    </section>
  );
}
