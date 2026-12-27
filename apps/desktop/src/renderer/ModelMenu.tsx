import { APP_NAME, decimal, type ModelState } from "@harness/protocol";
import type { HarnessStore, Snapshot } from "./connection.js";
import { modelName } from "./format.js";
import { Icon, Spinner } from "./icons.js";
import { tr } from "./texts/index.js";
import { confirmAction, Menu, type MenuItem, showError } from "./ui.js";

type Model = ModelState["models"][number];

const gigabytes = (bytes: number) =>
  tr.format.gigabytes(decimal((bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0)));

/** Подпись модели в списке: загружена и с каким окном или сколько займёт памяти. */
export function modelHint(m: Model): string {
  if (m.loaded) return tr.model.loaded + (m.window ? tr.model.window(Math.round(m.window / 1024)) : "");
  return tr.model.notLoaded + (m.sizeBytes ? tr.model.takes(gigabytes(m.sizeBytes)) : "");
}

/** Две строки внизу слева: какая модель и что с ней. */
export function modelFoot(snap: Pick<Snapshot, "status" | "models">): { name: string; state: string } {
  const { status, models } = snap;
  if (status !== "online" || !models)
    return { name: models?.current ? modelName(models.current.key) : APP_NAME, state: tr.model[status] };
  if (models.loading) return { name: modelName(models.loading), state: tr.common.modelLoading };
  if (models.current) return { name: modelName(models.current.key), state: tr.model.online };
  // список пуст, если сервер не ответил
  return {
    name: tr.model.none,
    state: models.models.length ? tr.model.press : tr.common.noServer,
  };
}

/** Перейти на модель; не загружена — сначала спросить: прежняя выгрузится. */
export async function chooseModel(store: HarnessStore, m: Model): Promise<void> {
  const { models } = store.getSnapshot();
  if (m.key === models?.current?.key) return;
  if (!m.loaded) {
    const now = (models?.models ?? []).filter((x) => x.loaded).map((x) => modelName(x.key));
    const ok = await confirmAction({
      title: tr.model.switchTitle(modelName(m.key)),
      text: tr.model.switchText(now, modelName(m.key) + (m.sizeBytes ? ` (${gigabytes(m.sizeBytes)})` : "")),
      ok: tr.model.switchOk,
    });
    if (!ok) return;
  }
  await store.switchModel(m.key);
}

/** Выбор модели (D-090). Сама по себе модель не загружается: только отсюда и после подтверждения. */
export function ModelMenu({ snap, store, busy }: { snap: Snapshot; store: HarnessStore; busy: boolean }) {
  const { models } = snap;
  const foot = modelFoot(snap);
  const loading = Boolean(models?.loading);
  const items: MenuItem[] = (models?.models ?? []).map((m) => ({
    key: m.key,
    label: modelName(m.key),
    hint: modelHint(m),
    checked: m.key === models?.current?.key,
    disabled: busy && m.key !== models?.current?.key,
    onSelect: () => void chooseModel(store, m).catch(showError),
  }));
  return (
    <Menu
      className="foot-model"
      label={tr.model.label(foot.name, foot.state)}
      title={snap.error ?? models?.problem ?? (busy ? tr.model.whenDone : tr.model.choose)}
      up
      disabled={snap.status !== "online" || loading || items.length === 0}
      onOpen={() => void store.refreshModels()}
      items={items}
    >
      {loading ? (
        <Spinner />
      ) : (
        <span
          className={`dot status-${snap.status === "online" && !models?.current && models ? "error" : snap.status}`}
        />
      )}
      <span className="foot-text">
        <span>{foot.name}</span>
        <span className="muted">{foot.state}</span>
      </span>
      {items.length > 1 ? <Icon name="down" size={12} /> : null}
    </Menu>
  );
}
