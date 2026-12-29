import { say } from "@harness/protocol/lang";
import { AUDIO_TYPES } from "./audio.js";
import { VIDEO_TYPES } from "./video.js";

const MEDIA = `\\.(?:${[...AUDIO_TYPES, ...VIDEO_TYPES].map((e) => e.slice(1)).join("|")})(?![\\w.])`;
const has = (pattern: string) => new RegExp(pattern, "i");

/** Ищут или ставят программу распознавания речи: `which whisper`, `import vosk`, `pip install openai-whisper`. */
const SPEECH_TOOL = has(
  String.raw`\b(?:which|command -v|import|pip3?|pipx|brew)\b[^\n;]*\b(?:(?:openai-|mlx[-_]|faster[-_])?whisper|speech_?recognition|vosk)`,
);
/** Смотрят, что за запись. */
const PROBE = has(String.raw`(?:^|[;&|(\n])\s*ffprobe\b[^\n;|]*${MEDIA}`);
/** Режут запись на кадры или вынимают звук. Обрезка и смена формата сюда не попадают: это работа с файлом. */
const TAKE_APART = has(
  String.raw`(?:^|[;&|(\n])\s*ffmpeg\b[^\n;|]*${MEDIA}[^\n;|]*(?:\s-vn\s|\.(?:png|jpe?g)(?![\w.]))`,
);

/**
 * Модель разбирает запись командами и ищет whisper, хотя read_file слышит звук и видит видео сам (BUG-075).
 * В описании инструмента это сказано, но вспоминает она не всегда; напоминаем там, где она сбилась.
 */
export function mediaNote(command: string): string {
  if (![SPEECH_TOOL, PROBE, TAKE_APART].some((re) => re.test(command))) return "";
  return say(
    "\n[Что сказано и показано в звуке и видео, читает read_file: дай ему путь к самой записи, он вернёт расшифровку речи и главные кадры. Другая программа для этого не нужна.]",
    "\n[What is said and shown in audio and video is read by read_file: give it the path of the recording itself, it returns the speech transcript and key frames. No other program is needed for this.]",
  );
}
