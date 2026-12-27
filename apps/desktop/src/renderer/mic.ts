import { tr } from "./texts/index.js";
/** Микрофон окна (U-02): 16 кГц, один канал — то, что ждёт Whisper, без перекодирования. */
export const RATE = 16_000;

export interface MicEvents {
  chunk(pcm: Int16Array): void;
  /** Микрофон отключили во время записи. */
  end(): void;
}
export type OpenMic = (on: MicEvents) => Promise<{ stop(): void }>;

export const openMic: OpenMic = async (on) => {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      // подавление эха меняет звук других программ на всё время записи
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    throw new Error(tr.voice.micErrors[(e as Error).name] ?? tr.voice.micFailed((e as Error).message));
  }
  const ctx = new AudioContext({ sampleRate: RATE });
  const stop = () => {
    for (const t of stream.getTracks()) t.stop();
    if (ctx.state !== "closed") void ctx.close();
  };
  try {
    await ctx.audioWorklet.addModule(new URL("./mic-worklet.js", import.meta.url));
    const node = new AudioWorkletNode(ctx, "mic", { channelCount: 1, channelCountMode: "explicit" });
    node.port.onmessage = (e: MessageEvent<Int16Array>) => on.chunk(e.data);
    ctx.createMediaStreamSource(stream).connect(node);
    // без выхода Chromium узел не считает; звука он не отдаёт
    node.connect(ctx.destination);
    await ctx.resume();
  } catch (e) {
    stop();
    throw e;
  }
  for (const t of stream.getAudioTracks()) t.onended = () => on.end();
  return { stop };
};
