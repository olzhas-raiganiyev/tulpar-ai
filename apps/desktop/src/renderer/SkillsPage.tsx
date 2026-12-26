import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { HarnessStore } from "./connection.js";
import { plural } from "./format.js";
import { Icon } from "./icons.js";
import { COUNCIL, type SkillView, skillGroups, skillTitle } from "./skills.js";
import { confirmAction, showError } from "./ui.js";

type State = Awaited<ReturnType<HarnessStore["skillsState"]>>;

/** Страница «Навыки» (S-01): у каждого выключатель, свои можно править, архив — вернуть. */
export function SkillsPage({ store }: { store: HarnessStore }) {
  const rev = useSyncExternalStore(store.subscribe, () => store.getSnapshot().memoryRev);
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setState(await store.skillsState());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [store]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: rev — агент записал навык, пока страница открыта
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
  const remove = async (name: string, text: string) => {
    const ok = await confirmAction({
      title: `Удалить навык ${name}?`,
      text: "Сам агент его больше не запишет. Вернуть можно на странице «Память», в списке «Что агент запомнил».",
      ok: "Удалить",
      danger: true,
    });
    if (ok) await act(() => store.saveSkill(name, "", text));
  };
  const archived = state?.archived ?? [];
  return (
    <section className="page" aria-label="Навыки">
      <div className="page-body">
        <h1>Навыки</h1>
        <p className="page-lead">
          Навык — готовый порядок действий для одного вида работы. Включённые агент видит и открывает сам,
          когда они подходят к задаче. Чем короче список, тем вернее он выбирает: включай под задачу, лишнее
          выключай. Действует со следующего сообщения, в открытых чатах тоже.
        </p>
        {error ? <p className="error">{error}</p> : null}
        {!state && !error ? <p className="muted">Загружаю…</p> : null}
        {state && !state.enabled ? <p className="muted">Навыки выключены в config.json.</p> : null}
        {skillGroups(state?.skills ?? []).map((g) => (
          <section key={g.title} className="rows">
            <h2>{g.title}</h2>
            {g.about ? <p className="muted rows-about">{g.about}</p> : null}
            {g.skills.map((s) => (
              <SkillRow
                key={s.path}
                skill={s}
                toggle={() => void act(() => store.enableSkill(s.name, !s.on))}
                save={(text, base) => act(() => store.saveSkill(s.name, text, base))}
                remove={() => void remove(s.name, s.text ?? "")}
              />
            ))}
            {g.council ? (
              <div className={`skill-row${state?.council ? "" : " off"}`}>
                <div className="skill">
                  <div className="skill-line">
                    <span className="skill-name">{COUNCIL.title}</span>
                    <span className="skill-about">{COUNCIL.about}</span>
                  </div>
                </div>
                <Switch
                  on={state?.council === true}
                  label={COUNCIL.title}
                  toggle={() => void act(() => store.enableCouncil(!state?.council))}
                />
              </div>
            ) : null}
          </section>
        ))}
        {archived.length ? (
          <section className="rows">
            <h2>В архиве</h2>
            <p className="muted rows-about">
              Их месяц не открывали. Понадобится такая работа — агент вернёт навык сам.
            </p>
            {archived.map((s) => (
              <div key={s.change} className="skill-archived">
                <span className="skill-name">{s.name}</span>
                <span className="skill-about">{s.description}</span>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => void act(() => store.undoMemory(s.change))}
                >
                  <Icon name="undo" size={14} /> Вернуть
                </button>
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </section>
  );
}

function SkillRow({
  skill: s,
  toggle,
  save,
  remove,
}: {
  skill: SkillView;
  toggle: () => void;
  save: (text: string, base: string) => Promise<boolean>;
  remove: () => void;
}) {
  const { title, about } = skillTitle(s);
  return (
    <div className={`skill-row${s.on ? "" : " off"}`}>
      <details className="skill">
        <summary>
          <span className="skill-name">{title}</span>
          <span className="skill-about">{about}</span>
          {s.idleDays ? (
            <span className="muted">не нужен {plural(s.idleDays, "день", "дня", "дней")}</span>
          ) : null}
        </summary>
        <p className="muted path">{s.path}</p>
        <SkillBody body={s.body} text={s.text} save={save} remove={remove} />
      </details>
      <Switch on={s.on} label={`Навык «${title}»`} toggle={toggle} />
    </div>
  );
}

function Switch({ on, label, toggle }: { on: boolean; label: string; toggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={on}
      aria-label={label}
      title={on ? "Выключить" : "Включить"}
      onClick={toggle}
    />
  );
}

/** Текст навыка; свой можно поправить или удалить. */
function SkillBody({
  body,
  text,
  save,
  remove,
}: {
  body: string;
  text: string | undefined;
  save: (text: string, base: string) => Promise<boolean>;
  remove: () => void;
}) {
  const [draft, setDraft] = useState<{ text: string; base: string } | null>(null);
  if (draft)
    return (
      <div className="skill-edit">
        <textarea
          // biome-ignore lint/a11y/noAutofocus: поле открыли кнопкой «Править», чтобы сразу писать
          autoFocus
          value={draft.text}
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          rows={Math.min(24, draft.text.split("\n").length + 2)}
          aria-label="Текст навыка"
        />
        <div className="memory-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!draft.text.trim()}
            onClick={() => void save(draft.text, draft.base).then((ok) => ok && setDraft(null))}
          >
            Сохранить
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setDraft(null)}>
            Отмена
          </button>
        </div>
      </div>
    );
  return (
    <>
      <pre>{body}</pre>
      {text !== undefined ? (
        <div className="memory-actions">
          <button type="button" className="text-btn" onClick={() => setDraft({ text, base: text })}>
            Править
          </button>
          <button type="button" className="text-btn" onClick={remove}>
            Удалить
          </button>
        </div>
      ) : null}
    </>
  );
}
