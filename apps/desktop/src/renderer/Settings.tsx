import { type AppSettings, lang, type Person } from "@harness/protocol";
import { useEffect, useRef, useState } from "react";
import type { HarnessStore, Snapshot } from "./connection.js";
import { EFFORTS, modelName } from "./format.js";
import { Spinner } from "./icons.js";
import { type LogStart, LogView } from "./LogView.js";
import { chooseLang, LANGS } from "./lang.js";
import { chooseModel, modelHint } from "./ModelMenu.js";
import { personExample, personForms } from "./person.js";
import { savedEffort, saveEffort } from "./prefs.js";
import { tr } from "./texts/index.js";
import { applyTheme, savedTheme, type Theme } from "./theme.js";
import { Switch, showError, WithCode } from "./ui.js";

export type SettingsTab = "general" | "model" | "look" | "log";

const TABS: SettingsTab[] = ["general", "model", "look", "log"];

/** Настройки (U-06, P7-01): шестерёнка внизу слева или ⌘,. Всё действует сразу, кнопки «Сохранить» нет. */
export function Settings({
  snap,
  store,
  tab,
  log,
  onTab,
  onOpen,
}: {
  snap: Snapshot;
  store: HarnessStore;
  tab: SettingsTab;
  /** С чем открыть журнал: новый объект — журнал начинается заново. */
  log: LogStart;
  onTab: (t: SettingsTab) => void;
  onOpen: (threadId: string) => void;
}) {
  return (
    <section className="settings" aria-label={tr.settings.title}>
      <header className="settings-head">
        <h1>{tr.settings.title}</h1>
        <div className="segments" role="tablist" aria-label={tr.settings.tabs}>
          {TABS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => onTab(t)}>
              {tr.settings[t]}
            </button>
          ))}
        </div>
      </header>
      {tab === "general" ? <General snap={snap} store={store} /> : null}
      {tab === "model" ? <ModelTab snap={snap} store={store} /> : null}
      {tab === "look" ? <Look /> : null}
      {tab === "log" ? <LogView snap={snap} store={store} start={log} onOpen={onOpen} /> : null}
    </section>
  );
}

/** Настройки демона; пока связи нет — `null`, после обрыва читаются заново. */
function useAppSettings(
  store: HarnessStore,
  online: boolean,
): [AppSettings | null, (s: AppSettings) => void] {
  const [settings, set] = useState<AppSettings | null>(null);
  useEffect(() => {
    if (online) void store.settings().then(set, showError);
  }, [store, online]);
  return [settings, set];
}

function General({ snap, store }: { snap: Snapshot; store: HarnessStore }) {
  const [settings, set] = useAppSettings(store, snap.status === "online");
  const learn = settings?.learn;
  return (
    <div className="settings-body">
      <fieldset className="setting">
        <legend>{tr.settings.lang}</legend>
        <div className="choices">
          {LANGS.map((l) => (
            <label key={l.key} lang={l.key}>
              <input type="radio" name="lang" checked={lang() === l.key} onChange={() => chooseLang(l.key)} />
              {l.label}
            </label>
          ))}
        </div>
        <p className="muted setting-about">{tr.settings.langAbout}</p>
      </fieldset>
      {settings ? (
        <PersonFields
          start={settings.person ?? {}}
          save={(person) => void store.saveSettings({ person }).then(set, showError)}
        />
      ) : null}
      {settings && learn === undefined ? <p className="muted">{tr.common.memoryOff}</p> : null}
      {learn !== undefined ? (
        <div className="setting-row">
          <div>
            <h2>{tr.settings.learn}</h2>
            <p className="muted">{tr.settings.learnAbout}</p>
          </div>
          <Switch
            on={learn}
            label={tr.settings.learn}
            toggle={() => void store.saveSettings({ learn: !learn }).then(set, showError)}
          />
        </div>
      ) : null}
    </div>
  );
}

const SAVE_AFTER = 600;

/** Имя и «ты» или «вы» (P7-02). Имя сохраняется само: после паузы, по Enter и при уходе со страницы. */
function PersonFields({ start, save }: { start: Person; save: (p: Person) => void }) {
  const [person, setPerson] = useState(start);
  const waiting = useRef<{ timer: number; person: Person } | null>(null);
  const write = useRef(save);
  write.current = save;
  const flush = () => {
    const w = waiting.current;
    if (!w) return;
    clearTimeout(w.timer);
    waiting.current = null;
    write.current(w.person);
  };
  const last = useRef(flush);
  last.current = flush;
  useEffect(() => () => last.current(), []);
  const change = (next: Person, after = 0) => {
    setPerson(next);
    clearTimeout(waiting.current?.timer);
    waiting.current = { person: next, timer: window.setTimeout(() => last.current(), after) };
  };
  return (
    <>
      <div className="setting">
        <label className="setting-label" htmlFor="person-name">
          {tr.settings.name}
        </label>
        <input
          id="person-name"
          className="setting-input"
          value={person.name ?? ""}
          maxLength={60}
          placeholder={tr.settings.nameHint}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => change({ ...person, name: e.target.value }, SAVE_AFTER)}
          onBlur={flush}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && flush()}
        />
      </div>
      <fieldset className="setting">
        <legend>{tr.settings.form}</legend>
        <div className="choices">
          {personForms().map((f) => (
            <label key={f.label}>
              <input
                type="radio"
                name="form"
                checked={person.form === f.form}
                onChange={() => change({ ...person, form: f.form })}
              />
              {f.label}
            </label>
          ))}
        </div>
        <p className="muted setting-about" aria-live="polite">
          {tr.settings.example(personExample(person))}
        </p>
      </fieldset>
    </>
  );
}

function ModelTab({ snap, store }: { snap: Snapshot; store: HarnessStore }) {
  const online = snap.status === "online";
  const [settings] = useAppSettings(store, online);
  const [, repaint] = useState(0);
  useEffect(() => {
    if (online) void store.refreshModels();
  }, [store, online]);
  const { models, model } = snap;
  const busy = Object.values(snap.info).some((i) => i.status === "running" || i.status === "queued");
  const effort = savedEffort(model?.efforts) ?? model?.effort;
  return (
    <div className="settings-body">
      <fieldset className="setting" disabled={!online || busy || Boolean(models?.loading)}>
        <legend>{tr.settings.model}</legend>
        <p className="muted setting-about">{busy ? tr.settings.modelBusy : tr.settings.modelAbout}</p>
        {(models?.models ?? []).map((m) => (
          <label key={m.key} className="choice">
            <input
              type="radio"
              name="model"
              checked={m.key === (models?.loading ?? models?.current?.key)}
              onChange={() => void chooseModel(store, m).catch(showError)}
            />
            <span>{modelName(m.key)}</span>
            <span className="muted">
              {models?.loading === m.key ? (
                <>
                  <Spinner /> {tr.common.modelLoading}
                </>
              ) : (
                modelHint(m)
              )}
            </span>
          </label>
        ))}
        {models && !models.models.length ? <p className="muted">{tr.settings.noServer}</p> : null}
      </fieldset>
      {model && model.efforts.length > 1 ? (
        <fieldset className="setting">
          <legend>{tr.settings.effort}</legend>
          <p className="muted setting-about">{tr.settings.effortAbout}</p>
          {model.efforts.map((e) => (
            <label key={e} className="choice">
              <input
                type="radio"
                name="effort"
                checked={e === effort}
                onChange={() => {
                  saveEffort(e);
                  repaint((n) => n + 1);
                }}
              />
              <span>{EFFORTS[e].label}</span>
              <span className="muted">{EFFORTS[e].hint}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {settings?.server ? (
        <p className="muted setting-about">
          <WithCode text={tr.settings.server(settings.server)} />
        </p>
      ) : null}
    </div>
  );
}

const themes = (): { key: Theme; label: string }[] => [
  { key: "system", label: tr.settings.themeSystem },
  { key: "light", label: tr.settings.themeLight },
  { key: "dark", label: tr.settings.themeDark },
];

function Look() {
  const [theme, setTheme] = useState(savedTheme);
  return (
    <div className="settings-body">
      <fieldset className="setting">
        <legend>{tr.settings.theme}</legend>
        <div className="themes">
          {themes().map((t) => (
            <label key={t.key} className="theme">
              <input
                type="radio"
                name="theme"
                checked={theme === t.key}
                onChange={() => {
                  applyTheme(t.key);
                  setTheme(t.key);
                }}
              />
              <span className={`theme-look theme-${t.key}`} aria-hidden="true">
                <i />
                <i />
              </span>
              {t.label}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
