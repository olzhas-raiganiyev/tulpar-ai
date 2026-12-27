import { useSyncExternalStore } from "react";
import { Icon, Spinner } from "./icons.js";
import { openMic } from "./mic.js";
import { tr } from "./texts/index.js";
import { showError, showInfo, showNews } from "./ui.js";
import { LEVELS, recordTime, Voice } from "./voice.js";

const bridge = window.harness?.voice;
/** Диктовка одна на окно; без моста (окно в браузере) её нет. */
export const voice = bridge
  ? new Voice({
      bridge,
      mic: openMic,
      info: showInfo,
      error: (text, need) =>
        need === "permission"
          ? showNews(text, { label: tr.voice.settings, run: () => bridge.settings() })
          : showError(text),
    })
  : null;

/** Запись над кнопками поля: время, громкость и что с ней сделать. */
export function VoiceBar({ voice, draftKey }: { voice: Voice; draftKey: string }) {
  const s = useSyncExternalStore(voice.subscribe, voice.get);
  if (s.step === "idle" || s.key !== draftKey) return null;
  if (s.step === "asking")
    return (
      <section className="voice-bar" aria-label={tr.voice.label}>
        <span className="voice-text" role="status">
          {s.problem ?? tr.voice.ask(recordTime(s.seconds))}
        </span>
        <div className="voice-end">
          <button type="button" className="chip" title={tr.voice.dropHint} onClick={() => voice.drop()}>
            {tr.common.remove}
          </button>
          <button
            type="button"
            className="btn"
            title={tr.voice.asFileHint}
            onClick={() => void voice.attachFile()}
          >
            {tr.voice.asFile}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            title={tr.voice.asTextHint}
            onClick={() => void voice.recognize()}
          >
            {s.problem ? tr.voice.again : tr.voice.asText}
          </button>
        </div>
      </section>
    );
  const recording = s.step === "recording";
  return (
    <section className="voice-bar" aria-label={tr.voice.label}>
      {recording ? <span className="voice-dot" /> : <Spinner />}
      <span className="voice-text" role="status">
        {recording ? tr.voice.label : s.step === "starting" ? tr.voice.starting : tr.voice.recognizing}
      </span>
      {recording ? (
        <>
          <span className="voice-time">{recordTime(s.seconds)}</span>
          <svg
            className="voice-levels"
            aria-hidden="true"
            viewBox={`0 0 ${LEVELS * 4} 20`}
            preserveAspectRatio="none"
          >
            {Array.from({ length: LEVELS }, (_, i) => {
              const h = 2 + 18 * (s.levels[s.levels.length - LEVELS + i] ?? 0);
              // biome-ignore lint/suspicious/noArrayIndexKey: полоски стоят на месте, меняется высота
              return <rect key={i} x={i * 4 + 1} y={(20 - h) / 2} width="2" height={h} rx="1" />;
            })}
          </svg>
        </>
      ) : null}
      <div className="voice-end">
        <button type="button" className="chip" title={tr.voice.cancelHint} onClick={() => voice.cancel()}>
          {tr.common.cancel}
        </button>
        {recording ? (
          <button
            type="button"
            className="btn btn-primary"
            title={tr.voice.finishHint}
            onClick={() => voice.finish()}
          >
            <Icon name="check" size={15} /> {tr.voice.finish}
          </button>
        ) : null}
      </div>
    </section>
  );
}
