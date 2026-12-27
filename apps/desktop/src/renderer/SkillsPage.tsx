import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { HarnessStore } from "./connection.js";
import { Icon } from "./icons.js";
import { type SkillView, skillGroups, skillTitle } from "./skills.js";
import { tr } from "./texts/index.js";
import { confirmAction, Switch, showError } from "./ui.js";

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
      title: tr.skills.removeTitle(name),
      text: tr.skills.removeText,
      ok: tr.common.remove,
      danger: true,
    });
    if (ok) await act(() => store.saveSkill(name, "", text));
  };
  const archived = state?.archived ?? [];
  return (
    <section className="page" aria-label={tr.skills.title}>
      <div className="page-body">
        <h1>{tr.skills.title}</h1>
        <p className="page-lead">{tr.skills.about}</p>
        {error ? <p className="error">{error}</p> : null}
        {!state && !error ? <p className="muted">{tr.common.loading}</p> : null}
        {state && !state.enabled ? <p className="muted">{tr.skills.off}</p> : null}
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
                    <span className="skill-name">{tr.skills.council.title}</span>
                    <span className="skill-about">{tr.skills.council.about}</span>
                  </div>
                </div>
                <Switch
                  on={state?.council === true}
                  label={tr.skills.council.title}
                  toggle={() => void act(() => store.enableCouncil(!state?.council))}
                />
              </div>
            ) : null}
          </section>
        ))}
        {archived.length ? (
          <section className="rows">
            <h2>{tr.skills.archive}</h2>
            <p className="muted rows-about">{tr.skills.archiveAbout}</p>
            {archived.map((s) => (
              <div key={s.change} className="skill-archived">
                <span className="skill-name">{s.name}</span>
                <span className="skill-about">{s.description}</span>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => void act(() => store.undoMemory(s.change))}
                >
                  <Icon name="undo" size={14} /> {tr.common.restore}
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
          {s.idleDays ? <span className="muted">{tr.skills.idle(s.idleDays)}</span> : null}
        </summary>
        <p className="muted path">{s.path}</p>
        <SkillBody body={s.body} text={s.text} save={save} remove={remove} />
      </details>
      <Switch on={s.on} label={tr.skills.label(title)} toggle={toggle} />
    </div>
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
          aria-label={tr.skills.body}
        />
        <div className="memory-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!draft.text.trim()}
            onClick={() => void save(draft.text, draft.base).then((ok) => ok && setDraft(null))}
          >
            {tr.common.save}
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setDraft(null)}>
            {tr.common.cancel}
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
            {tr.common.edit}
          </button>
          <button type="button" className="text-btn" onClick={remove}>
            {tr.common.remove}
          </button>
        </div>
      ) : null}
    </>
  );
}
