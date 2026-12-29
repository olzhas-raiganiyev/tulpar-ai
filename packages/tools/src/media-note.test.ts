import { describe, expect, it } from "vitest";
import { mediaNote } from "./media-note.js";

describe("подсказка про звук и видео (BUG-075)", () => {
  it("срабатывает, где агент обходит read_file", () => {
    for (const command of [
      "which whisper; which whisper-cpp; which ffmpeg",
      "cd /ws && which whisper || which ffmpeg",
      'python3 -c "import whisper; print(1)" 2>&1 | head -5',
      'which python3 && python3 -c "import speech_recognition"',
      "pip3 install --user openai-whisper 2>&1 | tail -20",
      "pip3 list 2>/dev/null | grep -iE 'whisper|vosk'",
      "ls -la /ws && ffprobe -v error -show_streams /ws/lesson.mp4 2>&1 | head -40",
      'ffprobe -v quiet "/ws/Моя запись.m4a"',
      "mkdir -p frames && ffmpeg -y -v error -i lesson.mp4 -vf fps=1 frames/f_%02d.png",
      "ffmpeg -y -i /ws/lesson.MOV -vn -ar 16000 -ac 1 audio.wav",
    ])
      expect(mediaNote(command), command).toContain("read_file");
  });

  it("молчит на обычной работе с файлами", () => {
    for (const command of [
      "ls -la /ws",
      "which ffmpeg python3",
      "ffmpeg -ss 600 -t 120 -i video.mp4 -c copy part.mp4",
      "ffmpeg -i song.wav song.mp3",
      "ffmpeg -i logo.png -vf scale=64:64 small.png",
      "cat whisper.md; grep -rn whisper src",
      "python3 -m unittest -q",
      "cp lesson.mp4 backup.mp4 && ls *.png",
    ])
      expect(mediaNote(command), command).toBe("");
  });
});
