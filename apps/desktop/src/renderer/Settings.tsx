import type { AppSettings, Person } from "@harness/protocol";
import { useEffect, useRef, useState } from "react";
import type { HarnessStore, Snapshot } from "./connection.js";
import { EFFORTS, modelName } from "./format.js";
import { Spinner } from "./icons.js";
import { type LogStart, LogView } from "./LogView.js";
import { chooseModel, modelHint } from "./ModelMenu.js";
import { FORMS, personExample } from "./person.js";
import { savedEffort, saveEffort } from "./prefs.js";
import { applyTheme, savedTheme, type Theme } from "./theme.js";
import { Switch, showError } from "./ui.js";

export type SettingsTab = "general" | "model" | "look" | "log";

const TABS: { key: SettingsTab; label: string }[] = [
  { key: "general", label: "Общее" },
  { key: "model", label: "Модель" },
  { key: "look", label: "Внешний вид" },
  { key: "log", label: "Журнал" },
];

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
    <section className="settings" aria-label="Настройки">
      <header className="settings-head">
        <h1>Настройки</h1>
        <div className="segments" role="tablist" aria-label="Разделы настроек">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => onTab(t.key)}
            >
              {t.label}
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
      {settings ? (
        <PersonFields
          start={settings.person ?? {}}
          save={(person) => void store.saveSettings({ person }).then(set, showError)}
        />
      ) : null}
      {settings && learn === undefined ? <p className="muted">Память выключена в config.json.</p> : null}
      {learn !== undefined ? (
        <div className="setting-row">
          <div>
            <h2>Запоминать из чатов</h2>
            <p className="muted">
              Когда модель свободна, агент перечитывает законченные чаты и записывает в память, что пригодится
              потом. Записи видно на странице «Память», каждую можно отменить. Чаты, которые прошли без
              разбора, он прочитает, когда включишь снова.
            </p>
          </div>
          <Switch
            on={learn}
            label="Запоминать из чатов"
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
          Как к вам обращаться
        </label>
        <input
          id="person-name"
          className="setting-input"
          value={person.name ?? ""}
          maxLength={60}
          placeholder="Имя, никнейм или что угодно ещё"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => change({ ...person, name: e.target.value }, SAVE_AFTER)}
          onBlur={flush}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && flush()}
        />
      </div>
      <fieldset className="setting">
        <legend>На «ты» или на «вы»</legend>
        <div className="choices">
          {FORMS.map((f) => (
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
          Например: «{personExample(person)}» Действует со следующего сообщения, в открытых чатах тоже.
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
        <legend>Модель</legend>
        <p className="muted setting-about">
          {busy
            ? "Агент сейчас работает. Сменить модель можно, когда он закончит."
            : "Одна на все чаты. Если выбрать незагруженную, LM Studio выгрузит нынешнюю."}
        </p>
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
                  <Spinner /> загружается…
                </>
              ) : (
                modelHint(m)
              )}
            </span>
          </label>
        ))}
        {models && !models.models.length ? <p className="muted">LM Studio не отвечает.</p> : null}
      </fieldset>
      {model && model.efforts.length > 1 ? (
        <fieldset className="setting">
          <legend>Рассуждения в новых чатах</legend>
          <p className="muted setting-about">
            Сколько модель думает перед ответом. В каждом чате это можно поменять отдельно.
          </p>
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
          Сервер моделей: <code>{settings.server}</code>. Адрес задаёт поле <code>baseUrl</code> в файле{" "}
          <code>~/.harness/config.json</code>, новый начнёт действовать после перезагрузки Mac.
        </p>
      ) : null}
    </div>
  );
}

const THEMES: { key: Theme; label: string }[] = [
  { key: "system", label: "Как в системе" },
  { key: "light", label: "Светлая" },
  { key: "dark", label: "Тёмная" },
];

function Look() {
  const [theme, setTheme] = useState(savedTheme);
  return (
    <div className="settings-body">
      <fieldset className="setting">
        <legend>Тема окна</legend>
        <div className="themes">
          {THEMES.map((t) => (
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
